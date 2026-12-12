// POST /api/tinulung/merchants/me/push/subscribe — simpan langganan
// Web Push browser pemilik merchant (sesi MERCHANT, Batch C). Body:
//   { endpoint, keys: { p256dh, auth }, user_agent? }
// endpoint UNIK (migrasi 029): satu browser = satu baris. Bila
// endpoint yang sama sebelumnya terikat driver/akun lain (browser
// yang sama dipakai bergantian), kepemilikan baris DIPINDAHKAN ke
// akun merchant ini (driver_id dikosongkan) — browser itu kini
// menerima push order masuk warung, bukan push pihak sebelumnya.
// Menolak 503 bila kunci VAPID belum dikonfigurasi.
import { ok, fail, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { pushEnabled, validatePushSubscription } from "../../../../../../lib/tinulung-push.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  if (!pushEnabled()) {
    return fail(serverErr(lang, "srv.push.not_configured"), 503, "PUSH_NOT_CONFIGURED");
  }
  const body = await request.json().catch(() => ({}));
  const endpoint = String(body.endpoint || "").trim();
  const p256dh = String(body.keys?.p256dh || "").trim();
  const authKey = String(body.keys?.auth || "").trim();
  const userAgent = String(body.user_agent || "").trim() || null;
  if (!endpoint || !p256dh || !authKey || !validatePushSubscription(endpoint, p256dh, authKey)) {
    return fail(serverErr(lang, "srv.push.subscription_invalid"), 400, "INVALID_SUBSCRIPTION");
  }
  try {
    const { rows } = await query(
      `INSERT INTO tinulung_push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             driver_id = NULL,
             p256dh = EXCLUDED.p256dh,
             auth = EXCLUDED.auth,
             user_agent = EXCLUDED.user_agent,
             updated_at = now()
       RETURNING id, user_id, endpoint, created_at, updated_at`,
      [auth.user.id, endpoint, p256dh, authKey, userAgent],
    );
    return ok({ subscribed: true, subscription: rows[0] });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
