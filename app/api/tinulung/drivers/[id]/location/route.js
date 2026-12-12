// POST /api/tinulung/drivers/[id]/location — update lokasi GPS driver.
// Body boleh menyertakan `bearing` (sudut arah 0–359,9 derajat, 0 = utara;
// pola Kemana: Position.angle) supaya pin driver di peta pelanggan bisa
// berputar mengikuti arah jalan. Bila tidak dikirim, bearing lama tetap.
// GET  /api/tinulung/drivers/[id]/location — kesegaran lokasi.
// Hanya driver itu sendiri atau admin. Kesegaran GPS:
// FRESH < 45 detik (selaras heartbeat ONLINE 10 detik + jendela
// dispatch 45 detik, klaster C poin 4), STALE < 5 menit,
// EXPIRED >= 5 menit. GET juga menjalankan auto-offline jujur:
// driver ONLINE tanpa trip yang GPS-nya berhenti >150 detik ditandai
// offline di server dan respons membawa auto_offline=true.
// last_idle_at diset saat driver mulai online tanpa order aktif
// (dipakai ranking dispatch: idle lebih lama menang).
import {
  ok,
  fail,
  readJson,
  isValidLatLng,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { getSessionUser } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { sweepStaleOnlineDrivers } from "../../../../../lib/tinulung-dispatch.js";
import { gpsFreshness } from "../../../../../lib/tinulung-driver-presence.js";
import { publishOrderEvent } from "../../../../../lib/tinulung-realtime.js";

export function freshnessOf(lastLocationAt) {
  return gpsFreshness(lastLocationAt);
}

async function authorize(request, id) {
  const user = await getSessionUser(request);
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  return user.role === "DRIVER" && user.driver_id === id;
}

export async function POST(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  if (!(await authorize(request, id))) {
    return fail(serverErr(lang, "srv.driver.location_forbidden_update"), 403, "FORBIDDEN");
  }
  const body = await readJson(request);
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!isValidLatLng(lat, lng)) {
    return fail(serverErr(lang, "srv.driver.location_invalid"), 400, "INVALID_LOCATION");
  }
  // Bearing opsional: 0–359,9 derajat. Nilai di luar itu diabaikan
  // (bukan error) supaya klien lama tanpa bearing tetap jalan.
  const bearingRaw = Number(body.bearing);
  const bearing = Number.isFinite(bearingRaw) && bearingRaw >= 0 && bearingRaw < 360
    ? Math.round(bearingRaw * 10) / 10
    : null;
  const isOnline = body.is_online === true;
  try {
    const { rows } = await query(
      `UPDATE tinulung_drivers
          SET last_lat = $1, last_lng = $2, last_location_at = now(),
              last_bearing = CASE WHEN $3::numeric IS NULL THEN last_bearing ELSE $3::numeric END,
              is_online = $4,
              last_idle_at = CASE
                WHEN $4 = true AND (is_online = false OR last_idle_at IS NULL)
                     AND NOT EXISTS (
                       SELECT 1 FROM tinulung_orders o
                        WHERE o.driver_id = tinulung_drivers.id
                          AND o.status IN ('ASSIGNED','ARRIVED','IN_TRIP'))
                THEN now() ELSE last_idle_at END,
              updated_at = now()
        WHERE id = $5
        RETURNING *`,
      [lat, lng, bearing, isOnline, id],
    );
    if (!rows.length) return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");
    const d = rows[0];
    // Teruskan posisi ke pelanggan order aktif driver ini lewat realtime
    // (best-effort; update DB sudah tersimpan — publish gagal tidak
    // membuat update lokasi gagal). Posisi terakhir + kesegaran GPS
    // tetap dibaca pelanggan dari detail order / /events bila WS mati.
    const locationPayload = {
      driver_id: d.id,
      lat,
      lng,
      bearing: d.last_bearing != null ? Number(d.last_bearing) : null,
      updated_at: d.last_location_at,
      ...freshnessOf(d.last_location_at),
    };
    try {
      const { rows: activeOrders } = await query(
        `SELECT id FROM tinulung_orders
          WHERE driver_id = $1 AND status IN ('ASSIGNED', 'ARRIVED', 'IN_TRIP')`,
        [id],
      );
      for (const o of activeOrders) {
        await publishOrderEvent({
          orderId: o.id,
          event: "location:update",
          payload: { location: locationPayload },
        });
      }
    } catch {
      /* publish realtime gagal -> posisi tetap tersimpan di DB */
    }
    return ok({
      driver_id: d.id,
      is_online: d.is_online,
      auto_offline: swept.length > 0,
      last_lat: d.last_lat,
      last_lng: d.last_lng,
      last_bearing: d.last_bearing != null ? Number(d.last_bearing) : null,
      last_location_at: d.last_location_at,
      ...freshnessOf(d.last_location_at),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  if (!(await authorize(request, id))) {
    return fail(serverErr(lang, "srv.driver.location_forbidden_view"), 403, "FORBIDDEN");
  }
  try {
    // Auto-offline jujur sebelum membaca status (hanya driver ini;
    // driver dengan trip aktif tidak disentuh sweep).
    const swept = await sweepStaleOnlineDrivers({ query }, id).catch(() => []);
    const { rows } = await query(
      "SELECT id, is_online, last_lat, last_lng, last_bearing, last_location_at FROM tinulung_drivers WHERE id = $1 LIMIT 1",
      [id],
    );
    if (!rows.length) return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");
    const d = rows[0];
    return ok({
      driver_id: d.id,
      is_online: d.is_online,
      auto_offline: swept.length > 0,
      last_lat: d.last_lat,
      last_lng: d.last_lng,
      last_bearing: d.last_bearing != null ? Number(d.last_bearing) : null,
      last_location_at: d.last_location_at,
      ...freshnessOf(d.last_location_at),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
