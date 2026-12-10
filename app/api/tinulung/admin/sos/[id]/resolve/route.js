// POST /api/tinulung/admin/sos/[id]/resolve — admin only.
// SOS OPEN -> RESOLVED (+ resolved_at).
import { ok, fail, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const { rows } = await query(
      `UPDATE tinulung_sos_alerts
          SET status = 'RESOLVED', resolved_at = now()
        WHERE id = $1 AND status = 'OPEN'
        RETURNING *`,
      [id],
    );
    if (!rows.length) {
      const exists = await query("SELECT id FROM tinulung_sos_alerts WHERE id = $1 LIMIT 1", [id]);
      if (!exists.rows.length) return fail(serverErr(lang, "srv.admin.sos_not_found"), 404, "NOT_FOUND");
      return fail(serverErr(lang, "srv.admin.sos_already_resolved"), 409, "ALREADY_RESOLVED");
    }
    return ok({ sos_alert: rows[0] });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
