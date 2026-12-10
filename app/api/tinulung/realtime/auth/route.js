// POST /api/tinulung/realtime/auth — otorisasi langganan channel privat
// Pusher (dipanggil pusher-js lewat authorizer kustom).
// Body: { socket_id, channel_name } — channel `private-order-<orderId>`.
// Syarat: (1) sesi backend sah (cookie httpOnly `tinulung_session`);
// (2) pemohon adalah pihak order itu (pelanggan pemilik / driver yang
// ditugaskan / admin) — token tidak valid atau bukan pihak order ->
// ditolak (401/403) dan pusher-js gagal subscribe.
// Mengembalikan { auth: "<key>:<hmac>" } (HMAC-SHA256 memakai
// PUSHER_SECRET di server; secret tidak pernah ke klien).
// Bila Pusher belum dikonfigurasi: 503 REALTIME_NOT_CONFIGURED — klien
// lalu memakai polling cerdas.
import { ok, fail, readJson, authorizeOrderParty, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAuth, getSessionUser } from "../../../../lib/tinulung-auth.js";
import { authorizePusherChannel, realtimeEnabled } from "../../../../lib/tinulung-realtime.js";
import { query } from "../../../../lib/tinulung-db.js";

// Kode error authorizePusherChannel (tinulung-realtime.js) -> kunci kamus
// (pesan asalnya di lib, tidak boleh diedit batch ini).
const REALTIME_CODE_KEYS = {
  REALTIME_NOT_CONFIGURED: "srv.realtime.not_configured",
  INVALID_SOCKET_ID: "srv.realtime.socket_invalid",
  INVALID_CHANNEL: "srv.realtime.channel_invalid",
};

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  if (!realtimeEnabled()) {
    return fail(
      serverErr(lang, "srv.realtime.not_configured"),
      503,
      "REALTIME_NOT_CONFIGURED",
    );
  }
  const body = await readJson(request);
  const socketId = String(body.socket_id ?? "");
  const channelName = String(body.channel_name ?? "");
  try {
    const signed = authorizePusherChannel({ socketId, channelName });
    if (signed.error) {
      const status = signed.code === "REALTIME_NOT_CONFIGURED" ? 503 : 400;
      const key = REALTIME_CODE_KEYS[signed.code];
      return fail(key ? serverErr(lang, key) : signed.error, status, signed.code);
    }
    // Pemohon harus pihak order yang channel-nya diminta.
    const { rows } = await query("SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1", [
      signed.orderId,
    ]);
    const order = rows[0];
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    const user = await getSessionUser(request);
    if (!authorizeOrderParty(user, order).allowed) {
      return fail(serverErr(lang, "srv.realtime.channel_forbidden"), 403, "FORBIDDEN");
    }
    return ok({ auth: signed.auth, channel: signed.channel });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
