// GET /api/tinulung/admin/sos — admin only. Daftar SOS, default yang terbuka.
// ?status=OPEN|RESOLVED (default OPEN), ?page=&limit=
import { ok, fail, pagination, pageMeta, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const status = (params.get("status") || "OPEN").toUpperCase();
  if (!["OPEN", "RESOLVED", "ALL"].includes(status)) {
    return fail(serverErr(lang, "srv.admin.sos_status_invalid"), 400, "INVALID_STATUS");
  }
  const { page, limit, offset } = pagination(params);
  const values = [];
  let where = "";
  if (status !== "ALL") {
    values.push(status);
    where = `WHERE status = $${values.length}`;
  }
  try {
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_sos_alerts ${where}`,
      values,
    );
    const { rows } = await query(
      `SELECT * FROM tinulung_sos_alerts
        ${where}
        ORDER BY created_at DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );
    return ok({
      sos_alerts: rows,
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
