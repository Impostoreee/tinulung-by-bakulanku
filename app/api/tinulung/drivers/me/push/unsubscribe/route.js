// POST /api/tinulung/drivers/me/push/unsubscribe — hapus langganan
// Web Push driver (sesi DRIVER). Body: { endpoint } — bila endpoint
// kosong, hapus SEMUA langganan driver ini (dipakai saat browser
// sudah unsubscribe tapi endpoint-nya tidak lagi diketahui klien).
// Selalu ok (idempotent): tidak ada baris pun tetap berhasil.
import { ok, fail, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => ({}));
  const endpoint = String(body.endpoint || "").trim();
  try {
    const result = endpoint
      ? await query(
          `DELETE FROM tinulung_push_subscriptions
            WHERE driver_id = $1 AND endpoint = $2`,
          [auth.driver.id, endpoint],
        )
      : await query(
          `DELETE FROM tinulung_push_subscriptions WHERE driver_id = $1`,
          [auth.driver.id],
        );
    return ok({ subscribed: false, removed: result.rowCount ?? 0 });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
