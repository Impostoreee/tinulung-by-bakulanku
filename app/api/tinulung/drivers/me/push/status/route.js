// GET /api/tinulung/drivers/me/push/status — status notifikasi push
// driver yang sedang masuk (sesi DRIVER). Mengembalikan:
//   { configured, public_key, subscribed }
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
  try {
    const { rows } = await query(
      `SELECT COUNT(*)::int AS n FROM tinulung_push_subscriptions
        WHERE driver_id = $1`,
      [driverId],
    );
    return ok({
      configured: pushEnabled(),
      public_key: vapidPublicKey(),
      subscribed: (rows[0]?.n ?? 0) > 0,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
