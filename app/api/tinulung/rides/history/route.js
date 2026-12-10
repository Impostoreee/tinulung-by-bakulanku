// GET /api/tinulung/rides/history — riwayat perjalanan.
// Filter per peran + paginasi, anti-IDOR seperti detail order:
// - pelanggan (sesi CUSTOMER): hanya order miliknya.
// - driver (sesi DRIVER): hanya order yang ditugaskan padanya.
// - admin (sesi ADMIN): semua; boleh filter ?customer_id= / ?driver_id=.
// ?status= & ?page= & ?limit=.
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
      where.push(`customer_id = $${values.length}`);
    }
    if (dId) {
      values.push(dId);
      where.push(`driver_id = $${values.length}`);
    }
  } else if (customer) {
    values.push(customer.id);
    where.push(`customer_id = $${values.length}`);
  } else if (driver) {
    values.push(driver.id);
    where.push(`driver_id = $${values.length}`);
  }
  if (status) {
    values.push(status.toUpperCase());
    where.push(`status = $${values.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  try {
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_orders ${whereSql}`,
      values,
    );
    const { rows } = await query(
      `SELECT * FROM tinulung_orders
        ${whereSql}
        ORDER BY created_at DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );
    return ok({
      rides: rows.map((r) => serializeOrder(r, { admin })),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
