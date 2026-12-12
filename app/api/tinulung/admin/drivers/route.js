// GET /api/tinulung/admin/drivers — admin only.
// Daftar driver, default filter status=PENDING (antrean verifikasi).
// ?status=PENDING|APPROVED|REJECTED|SUSPENDED (atau "all"), ?page=&limit=
// Setiap baris menyertakan ringkasan dokumen (jumlah APPROVED per jenis).
import { ok, fail, pagination, pageMeta, serializeDriver, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { normalizeDriverCodeInput } from "../../../../lib/tinulung-driver-code.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const status = (params.get("status") || "PENDING").toUpperCase();
  const { page, limit, offset } = pagination(params);
  const where = [];
  const values = [];
  if (status !== "ALL") {
    if (!["PENDING", "APPROVED", "REJECTED", "SUSPENDED"].includes(status)) {
      return fail(serverErr(lang, "srv.admin.drivers_status_invalid"), 400, "INVALID_STATUS");
    }
    values.push(status);
    where.push(`d.status = $${values.length}`);
  }
  // Pencarian admin: kode TL-xxxx (juga "tl-1"/"0001"), nama, HP, plat.
  const q = (params.get("q") || "").trim();
  if (q) {
    const code = normalizeDriverCodeInput(q);
    values.push(code || `%${q}%`);
    where.push(code
      ? `d.driver_code = $${values.length}`
      : `(d.name ILIKE $${values.length} OR d.phone ILIKE $${values.length} OR d.vehicle_plate ILIKE $${values.length} OR d.driver_code ILIKE $${values.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  try {
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_drivers d ${whereSql}`,
      values,
    );
    const { rows } = await query(
      `SELECT d.*,
              COALESCE((
                SELECT json_object_agg(doc_type, status)
                  FROM (
                    SELECT DISTINCT ON (doc_type) doc_type, status
                      FROM tinulung_driver_documents
                     WHERE driver_id = d.id
                     ORDER BY doc_type, created_at DESC
                  ) latest
              ), '{}'::json) AS docs_summary
         FROM tinulung_drivers d
        ${whereSql}
        ORDER BY d.created_at ASC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );
    return ok({
      drivers: rows.map((r) => ({
        ...serializeDriver(r, { selfOrAdmin: true }),
        docs_summary: r.docs_summary ?? {},
      })),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
