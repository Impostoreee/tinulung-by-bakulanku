// POST /api/tinulung/sos — buat SOS alert (tombol darurat).
// GET  /api/tinulung/sos?user_id= — status SOS milik sendiri.
// Body POST: { user_id, user_role, lat, lng, order_id? }.
// user_id harus sama dengan id di header (anti-IDOR). Admin menindaklanjuti
// lewat GET /api/tinulung/admin/sos dan POST /admin/sos/[id]/resolve.
import { ok, fail, readJson, pagination, pageMeta, isValidLatLng, dbErrorResponse } from "../../../lib/tinulung-helpers.js";
import { requireCustomerOrDriver, getCustomer, getDriver } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";

export async function POST(request) {
  const auth = requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const userId = String(body.user_id ?? "").trim();
  const userRole = String(body.user_role ?? "").trim().toUpperCase();
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const selfId = auth.customer?.id ?? auth.driver?.id;
  if (!userId || userId !== selfId) {
    return fail("user_id harus sama dengan id di header sesi.", 403, "FORBIDDEN");
  }
  if (!["CUSTOMER", "DRIVER"].includes(userRole)) {
    return fail("user_role harus CUSTOMER atau DRIVER.", 400, "INVALID_BODY");
  }
  if (!isValidLatLng(lat, lng)) {
    return fail("lat/lng wajib angka koordinat valid.", 400, "INVALID_LOCATION");
  }
  try {
    if (body.order_id) {
      const { rows } = await query("SELECT id FROM tinulung_orders WHERE id = $1 LIMIT 1", [body.order_id]);
      if (!rows.length) return fail("order_id tidak ditemukan.", 404, "NOT_FOUND");
    }
    const { rows } = await query(
      `INSERT INTO tinulung_sos_alerts
         (user_id, user_role, order_id, lat, lng, status)
       VALUES ($1,$2,$3,$4,$5,'OPEN')
       RETURNING *`,
      [userId, userRole, body.order_id ?? null, lat, lng],
    );
    return ok(
      { sos_alert: rows[0], note: "SOS tercatat sebagai OPEN. Admin akan menindaklanjuti." },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function GET(request) {
  const auth = requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const userId = params.get("user_id");
  const selfId = auth.customer?.id ?? auth.driver?.id;
  if (!userId || userId !== selfId) {
    return fail("user_id harus sama dengan id di header sesi.", 403, "FORBIDDEN");
  }
  const { page, limit, offset } = pagination(params);
  try {
    const totalRes = await query(
      "SELECT COUNT(*)::int AS total FROM tinulung_sos_alerts WHERE user_id = $1",
      [userId],
    );
    const { rows } = await query(
      `SELECT * FROM tinulung_sos_alerts
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );
    return ok({
      sos_alerts: rows,
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err);
  }
}
