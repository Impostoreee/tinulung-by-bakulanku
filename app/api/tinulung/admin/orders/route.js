// GET /api/tinulung/admin/orders — admin only.
// Default: order live (SCHEDULED / SEARCHING / ASSIGNED / ARRIVED /
// IN_TRIP). Riwayat: ?status=COMPLETED | CANCELLED (satu status
// riwayat), atau ?status=ALL (semua order). Pencarian server-side:
// ?search= cocok sebagian (ILIKE) pada nama pelanggan, nomor HP
// pelanggan, atau ID order — jalan bersama filter status.
// Paginasi: ?page=&limit= (default 20/halaman, terbaru dulu). Admin
// melihat fare_snapshot lengkap.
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
  const HISTORY_STATUSES = ["COMPLETED", "CANCELLED"];
  const VALID_STATUSES = [...ACTIVE_ORDER_STATUSES, ...HISTORY_STATUSES, "ALL"];
  if (status && !VALID_STATUSES.includes(status)) {
    return fail(serverErr(lang, "srv.admin.orders_status_invalid", { statuses: VALID_STATUSES.join(", ") }), 400, "INVALID_STATUS");
  }
  const { page, limit, offset } = pagination(params);
  const search = (params.get("search") || "").trim();
  const values = [];
  // JOIN driver supaya daftar juga membawa nama + kendaraan driver
  // (serializeOrder meneruskannya bila ada di baris). `status` harus
  // dikualifikasi o.status karena tinulung_drivers juga punya status.
  let where;
  if (status === "ALL") {
    where = "1 = 1";
  } else if (status) {
    values.push(status);
    where = `o.status = $${values.length}`;
  } else {
    values.push(ACTIVE_ORDER_STATUSES);
    where = `o.status = ANY ($1::text[])`;
  }
  // Pencarian server-side (nama pelanggan / HP pelanggan / ID order)
  // — jalan bersama filter status; kolom customer_name + customer_phone
  // tersimpan di tinulung_orders (denormalisasi saat order dibuat).
  if (search) {
    values.push(`%${search}%`);
    const n = values.length;
    where = `(${where}) AND (o.customer_name ILIKE $${n} OR o.customer_phone ILIKE $${n} OR o.id::text ILIKE $${n})`;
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
