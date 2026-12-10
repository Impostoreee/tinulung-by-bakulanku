// POST /api/tinulung/sos — buat SOS alert (tombol darurat).
// GET  /api/tinulung/sos — status SOS milik sendiri.
// Identitas (user_id + user_role) diambil dari SESI backend — klien tidak
// lagi mengirim identitas yang bisa dipalsukan. Body POST: { lat, lng,
// order_id? }; field lama user_id/user_role bila ikut dikirim harus sama
// dengan sesi (bila tidak, 403). Admin menindaklanjuti lewat
// GET /api/tinulung/admin/sos dan POST /admin/sos/[id]/resolve.
import { ok, fail, readJson, pagination, pageMeta, isValidLatLng, dbErrorResponse } from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { requireCustomerOrDriver } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";

// Id + peran dari sesi: pelanggan = user id, driver = driver id (uuid).
function sessionIdentity(auth) {
  if (auth.customer) return { id: auth.customer.id, role: "CUSTOMER" };
  return { id: auth.driver.id, role: "DRIVER" };
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const self = sessionIdentity(auth);
  // Kompatibilitas klien lama yang masih mengirim user_id/user_role:
  // bila dikirim, harus sama dengan sesi.
  if (body.user_id && String(body.user_id) !== self.id) {
    return fail(serverErr(lang, "srv.sos.user_id_mismatch"), 403, "FORBIDDEN");
  }
  if (body.user_role && String(body.user_role).toUpperCase() !== self.role) {
    return fail(serverErr(lang, "srv.sos.user_role_mismatch"), 403, "FORBIDDEN");
  }
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!isValidLatLng(lat, lng)) {
    return fail(serverErr(lang, "srv.driver.location_invalid"), 400, "INVALID_LOCATION");
  }
  try {
    if (body.order_id) {
      const { rows } = await query("SELECT id FROM tinulung_orders WHERE id = $1 LIMIT 1", [body.order_id]);
      if (!rows.length) return fail(serverErr(lang, "srv.sos.order_not_found"), 404, "NOT_FOUND");
    }
    const { rows } = await query(
      `INSERT INTO tinulung_sos_alerts
         (user_id, user_role, order_id, lat, lng, status)
       VALUES ($1,$2,$3,$4,$5,'OPEN')
       RETURNING *`,
      [self.id, self.role, body.order_id ?? null, lat, lng],
    );
    return ok(
      { sos_alert: rows[0], note: serverErr(lang, "srv.sos.recorded_note") },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const self = sessionIdentity(auth);
  // ?user_id= opsional (kompat klien lama); bila diisi harus sama sesi.
  const userId = params.get("user_id") || self.id;
  if (userId !== self.id) {
    return fail(serverErr(lang, "srv.sos.forbidden_view"), 403, "FORBIDDEN");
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
    return dbErrorResponse(err, lang);
  }
}
