// POST /api/tinulung/drivers/me/push/subscribe — simpan langganan
// Web Push browser driver (sesi DRIVER). Body:
//   { endpoint, keys: { p256dh, auth }, user_agent? }
// endpoint UNIK (migrasi 029): satu browser = satu baris; subscribe
// ulang dari browser yang sama hanya memperbarui kunci + driver.
// Menolak 503 bila kunci VAPID belum dikonfigurasi — langganan tanpa
// kunci server tidak akan pernah bisa dikirimi push.
import { ok, fail, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { pushEnabled, validatePushSubscription } from "../../../../../../lib/tinulung-push.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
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
      `INSERT INTO tinulung_push_subscriptions (driver_id, endpoint, p256dh, auth, user_agent)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE
         SET driver_id = EXCLUDED.driver_id,
             user_id = NULL,
             p256dh = EXCLUDED.p256dh,
             auth = EXCLUDED.auth,
             user_agent = EXCLUDED.user_agent,
             updated_at = now()
       RETURNING id, driver_id, endpoint, created_at, updated_at`,
      [auth.driver.id, endpoint, p256dh, authKey, userAgent],
    );
    return ok({ subscribed: true, subscription: rows[0] });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
