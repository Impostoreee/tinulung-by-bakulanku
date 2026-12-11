// GET /api/tinulung/admin/merchants — admin only.
// Antrean verifikasi merchant T Merchant (keputusan Andrea: verifikasi
// manual oleh admin). Default filter status=PENDING.
// ?status=PENDING|APPROVED|REJECTED|SUSPENDED (atau "all"), ?page=&limit=
// Urut created_at ASC (yang paling lama menunggu di atas). Join
// tinulung_users untuk owner_name/owner_email/owner_phone; serialize
// admin menyertakan nomor rekening penuh (hanya untuk admin).
// Kolom status/owner_user_id dst. dibuat migrasi 034 (backend).
import { ok, fail, pagination, pageMeta, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { serializeMerchant } from "../../../../lib/tinulung-merchant.js";

const STATUSES = ["PENDING", "APPROVED", "REJECTED", "SUSPENDED"];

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
    if (!STATUSES.includes(status)) {
      return fail(serverErr(lang, "srv.merchant.admin_status_invalid"), 400, "INVALID_STATUS");
    }
    values.push(status);
    where.push(`m.status = $${values.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  try {
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_food_merchants m ${whereSql}`,
      values,
    );
    const { rows } = await query(
      `SELECT m.*,
              u.name  AS owner_name,
              u.email AS owner_email,
              u.phone AS owner_phone
         FROM tinulung_food_merchants m
         LEFT JOIN tinulung_users u ON u.id = m.owner_user_id
        ${whereSql}
        ORDER BY m.created_at ASC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );
    return ok({
      merchants: rows.map((r) => serializeMerchant(r, { admin: true })),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
