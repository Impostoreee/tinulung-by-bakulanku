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
  // JOIN driver supaya daftar juga membawa nama + kendaraan driver
  // (serializeOrder meneruskannya bila ada di baris). `status` harus
  // dikualifikasi o.status karena tinulung_drivers juga punya status.
  let where = `o.status = ANY ($1::text[])`;
  values.push(ACTIVE_ORDER_STATUSES);
  if (status) {
    values.push(status);
    where = `o.status = $${values.length}`;
  }
  const join = `tinulung_orders o LEFT JOIN tinulung_drivers d ON d.id = o.driver_id`;
  try {
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM ${join} WHERE ${where}`,
      values,
    );
    const { rows } = await query(
      `SELECT o.*, d.name AS driver_name,
              d.vehicle_brand AS driver_vehicle_brand,
              d.vehicle_plate AS driver_vehicle_plate,
              (SELECT d2.id FROM tinulung_driver_documents d2
                WHERE d2.driver_id = o.driver_id
                  AND d2.doc_type = 'FOTO_WAJAH'
                  AND d2.status = 'APPROVED'
                ORDER BY d2.updated_at DESC, d2.created_at DESC LIMIT 1) AS driver_photo_document_id
         FROM ${join}
        WHERE ${where}
        ORDER BY o.created_at DESC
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
