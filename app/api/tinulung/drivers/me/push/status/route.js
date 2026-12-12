// GET /api/tinulung/drivers/me/push/status?endpoint=... — status
// notifikasi push PERANGKAT INI untuk driver yang sedang masuk
// (sesi DRIVER, klaster A poin 5). Mengembalikan:
//   { configured, public_key, subscribed, device_subscribed,
//     any_subscribed }
// subscribed/device_subscribed hanya true bila endpoint browser yang
// dikirim terdaftar untuk driver ini; tanpa endpoint (browser ini
// belum berlangganan) keduanya false walau perangkat lain aktif.
// any_subscribed = ada langganan di perangkat mana pun (info saja).
// configured=false berarti kunci VAPID belum diisi di env Vercel —
// klien menampilkan penjelasan, bukan error. public_key BOLEH ke
// klien (kunci publik VAPID memang dipakai browser untuk subscribe).
import { ok, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { requireDriver } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { pushEnabled, vapidPublicKey } from "../../../../../../lib/tinulung-push.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  const endpoint = String(
    new URL(request.url).searchParams.get("endpoint") || "",
  ).trim();
  try {
    const { rows } = await query(
      `SELECT COUNT(*)::int AS n,
              COUNT(*) FILTER (WHERE endpoint = $2)::int AS device_n
         FROM tinulung_push_subscriptions
        WHERE driver_id = $1`,
      [driverId, endpoint],
    );
    const deviceSubscribed = Boolean(endpoint) && (rows[0]?.device_n ?? 0) > 0;
    return ok({
      configured: pushEnabled(),
      public_key: vapidPublicKey(),
      subscribed: deviceSubscribed,
      device_subscribed: deviceSubscribed,
      any_subscribed: (rows[0]?.n ?? 0) > 0,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
