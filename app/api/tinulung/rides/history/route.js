// GET /api/tinulung/rides/history — riwayat perjalanan.
// Filter per peran + paginasi, anti-IDOR seperti detail order:
// - pelanggan (sesi CUSTOMER): hanya order miliknya.
// - driver (sesi DRIVER): hanya order yang ditugaskan padanya.
// - admin (sesi ADMIN): semua; boleh filter ?customer_id= / ?driver_id=.
// ?status= & ?page= & ?limit= (default 20, maks 100; respons menyertakan
// pagination { page, limit, total, total_pages } — klien tahu habis
// saat page >= total_pages). Urutan terbaru dulu dengan tiebreaker
// id DESC supaya paging offset stabil (tidak ada duplikat antar
// halaman walau created_at sama persis).
import { ok, fail, pagination, pageMeta, serializeOrder, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireCustomerOrDriver, getCustomer, getDriver, isAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const customer = await getCustomer(request);
  const driver = await getDriver(request);
  const admin = await isAdmin(request);
  const { page, limit, offset } = pagination(params);
  const status = params.get("status");

  const where = [];
  const values = [];
  if (admin) {
    const cId = params.get("customer_id");
    const dId = params.get("driver_id");
    if (cId) {
      values.push(cId);
      where.push(`o.customer_id = $${values.length}`);
    }
    if (dId) {
      values.push(dId);
      where.push(`o.driver_id = $${values.length}`);
    }
  } else if (customer) {
    values.push(customer.id);
    where.push(`o.customer_id = $${values.length}`);
  } else if (driver) {
    values.push(driver.id);
    where.push(`o.driver_id = $${values.length}`);
  }
  if (status) {
    values.push(status.toUpperCase());
    where.push(`o.status = $${values.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  try {
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_orders o ${whereSql}`,
      values,
    );
    const { rows } = await query(
      `SELECT o.*,
              d.name AS driver_name,
              d.vehicle_type AS driver_vehicle_type,
              d.vehicle_brand AS driver_vehicle_brand,
              d.vehicle_plate AS driver_vehicle_plate,
              d.rating_avg AS driver_rating_avg,
              d.rating_count AS driver_rating_count,
              (SELECT d2.id FROM tinulung_driver_documents d2
                WHERE d2.driver_id = o.driver_id
                  AND d2.doc_type = 'FOTO_WAJAH'
                  AND d2.status = 'APPROVED'
                ORDER BY d2.updated_at DESC, d2.created_at DESC LIMIT 1) AS driver_photo_document_id
         FROM tinulung_orders o
         LEFT JOIN tinulung_drivers d ON d.id = o.driver_id
        ${whereSql}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );
    return ok({
      rides: rows.map((r) => serializeOrder(r, { admin, driverPhoto: true })),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
