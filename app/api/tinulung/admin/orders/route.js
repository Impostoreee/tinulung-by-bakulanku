// GET /api/tinulung/admin/orders — admin only.
// Order live: SCHEDULED / SEARCHING / ASSIGNED / ARRIVED / IN_TRIP.
// ?status= (satu status live) & paginasi. Admin melihat fare_snapshot lengkap.
import { ok, fail, pagination, pageMeta, serializeOrder, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { ACTIVE_ORDER_STATUSES } from "../../../../lib/tinulung-helpers.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const status = (params.get("status") || "").toUpperCase();
  if (status && !ACTIVE_ORDER_STATUSES.includes(status)) {
    return fail(serverErr(lang, "srv.admin.orders_status_invalid", { statuses: ACTIVE_ORDER_STATUSES.join(", ") }), 400, "INVALID_STATUS");
  }
  const { page, limit, offset } = pagination(params);
  const values = [];
  let where = `status = ANY ($1::text[])`;
  values.push(ACTIVE_ORDER_STATUSES);
  if (status) {
    values.push(status);
    where = `status = $${values.length}`;
  }
  try {
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_orders WHERE ${where}`,
      values,
    );
    const { rows } = await query(
      `SELECT * FROM tinulung_orders
        WHERE ${where}
        ORDER BY created_at DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );
    return ok({
      orders: rows.map((r) => serializeOrder(r, { admin: true })),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
