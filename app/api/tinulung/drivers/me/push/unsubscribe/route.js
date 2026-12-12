// POST /api/tinulung/drivers/me/push/unsubscribe — hapus langganan
// Web Push PERANGKAT INI (sesi DRIVER, klaster A poin 5).
// Body: { endpoint } — hanya baris endpoint itu yang dihapus;
// endpoint kosong TIDAK menghapus apa pun (dulu menghapus semua
// perangkat driver ini). Selalu ok (idempotent).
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
      : { rowCount: 0 };
    return ok({ subscribed: false, removed: result.rowCount ?? 0 });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
