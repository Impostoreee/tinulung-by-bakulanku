// POST /api/tinulung/drivers — pendaftaran driver baru (status PENDING,
// menunggu verifikasi admin). Nomor HP dinormalisasi ke E.164 (+62).
// GET  /api/tinulung/drivers?id= — profil driver sendiri (sesi DRIVER
//      dengan driver_id sama) atau admin.
import {
  ok,
  fail,
  readJson,
  serializeDriver,
  normalizePhone,
  dbErrorResponse,
} from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { getDriver, isAdmin } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";

const VEHICLE_TYPES = ["MOTOR", "MOBIL", "PICKUP", "VAN", "BOX", "ENGKEL", "CDD", "FUSO"];
// Kategori kendaraan: 'standard' (semua kendaraan) atau 'comfort'
// (motor besar: NMAX, PCX, Aerox, ADV, Vario 160, dsb.). Comfort hanya
// untuk MOTOR — T-Bike Comfort hanya didispatch ke driver MOTOR + comfort.
const VEHICLE_CATEGORIES = ["standard", "comfort"];

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  const name = String(body.name ?? "").trim();
  const phone = normalizePhone(body.phone);
  const email = body.email ? String(body.email).trim() : null;
  const vehicleType = String(body.vehicle_type ?? "").trim().toUpperCase();
  const vehicleBrand = String(body.vehicle_brand ?? "").trim();
  const vehiclePlate = String(body.vehicle_plate ?? "").trim().toUpperCase();
  const vehicleCategory = String(body.vehicle_category ?? "standard").trim().toLowerCase();
  if (!name) return fail(serverErr(lang, "srv.driver.name_required"), 400, "INVALID_BODY");
  if (!phone) return fail(serverErr(lang, "srv.driver.phone_invalid"), 400, "INVALID_PHONE");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fail(serverErr(lang, "srv.driver.email_invalid"), 400, "INVALID_EMAIL");
  }
  if (!VEHICLE_TYPES.includes(vehicleType)) {
    return fail(serverErr(lang, "srv.driver.vehicle_type"), 400, "INVALID_VEHICLE");
  }
  if (!VEHICLE_CATEGORIES.includes(vehicleCategory)) {
    return fail(serverErr(lang, "srv.driver.vehicle_category"), 400, "INVALID_VEHICLE");
  }
  if (vehicleCategory === "comfort" && vehicleType !== "MOTOR") {
    return fail(serverErr(lang, "srv.driver.comfort_motor_only"), 400, "INVALID_VEHICLE");
  }
  if (!vehicleBrand || !vehiclePlate) {
    return fail(serverErr(lang, "srv.driver.vehicle_required"), 400, "INVALID_VEHICLE");
  }
  try {
    const dup = await query("SELECT id FROM tinulung_drivers WHERE phone = $1 LIMIT 1", [phone]);
    if (dup.rows.length > 0) {
      return fail(serverErr(lang, "srv.driver.phone_duplicate"), 409, "DUPLICATE_PHONE");
    }
    const { rows } = await query(
      `INSERT INTO tinulung_drivers
         (name, phone, email, vehicle_type, vehicle_brand, vehicle_plate, vehicle_category, status, is_online)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',false)
       RETURNING *`,
      [name, phone, email, vehicleType, vehicleBrand, vehiclePlate, vehicleCategory],
    );
    return ok(
      { driver: serializeDriver(rows[0], { selfOrAdmin: true }), note: serverErr(lang, "srv.driver.registered_note") },
      201,
    );
  } catch (err) {
    if (err.code === "23505") return fail(serverErr(lang, "srv.driver.phone_duplicate"), 409, "DUPLICATE_PHONE");
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request) {
  const lang = await getServerLang();
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? params.get("driver_id");
  if (!id) return fail(serverErr(lang, "srv.driver.id_required"), 400, "INVALID_BODY");
  const driver = await getDriver(request);
  const selfOrAdmin = await isAdmin(request) || (driver && driver.id === id);
  if (!selfOrAdmin) {
    return fail(serverErr(lang, "srv.driver.forbidden_profile"), 403, "FORBIDDEN");
  }
  try {
    const { rows } = await query("SELECT * FROM tinulung_drivers WHERE id = $1 LIMIT 1", [id]);
    if (!rows.length) return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");
    return ok({ driver: serializeDriver(rows[0], { selfOrAdmin: true }) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

// PATCH /api/tinulung/drivers?id= — edit profil driver sendiri
// (halaman Akun, 11 Des 2026). Hanya driver pemilik profil yang boleh
// mengubah, dan hanya: name, vehicle_brand, vehicle_plate,
// vehicle_category. TIDAK bisa mengubah phone, email, vehicle_type,
// status, atau rating — phone dipakai sebagai identitas login OTP,
// vehicle_type memengaruhi dispatch, status/rating milik admin/sistem.
export async function PATCH(request) {
  const lang = await getServerLang();
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? params.get("driver_id");
  if (!id) return fail(serverErr(lang, "srv.driver.id_required"), 400, "INVALID_BODY");
  const driver = await getDriver(request);
  if (!driver || driver.id !== id) {
    return fail(serverErr(lang, "srv.driver.forbidden_profile"), 403, "FORBIDDEN");
  }
  const body = await readJson(request);
  const name = String(body.name ?? "").trim();
  const vehicleBrand = String(body.vehicle_brand ?? "").trim();
  const vehiclePlate = String(body.vehicle_plate ?? "").trim().toUpperCase();
  const vehicleCategory = String(body.vehicle_category ?? "standard").trim().toLowerCase();
  if (!name) return fail(serverErr(lang, "srv.driver.name_required"), 400, "INVALID_BODY");
  if (!vehicleBrand || !vehiclePlate) {
    return fail(serverErr(lang, "srv.driver.vehicle_required"), 400, "INVALID_BODY");
  }
  if (!VEHICLE_CATEGORIES.includes(vehicleCategory)) {
    return fail(serverErr(lang, "srv.driver.vehicle_category"), 400, "INVALID_VEHICLE");
  }
  try {
    const { rows } = await query("SELECT * FROM tinulung_drivers WHERE id = $1 LIMIT 1", [id]);
    if (!rows.length) return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");
    const current = rows[0];
    if (vehicleCategory === "comfort" && current.vehicle_type !== "MOTOR") {
      return fail(serverErr(lang, "srv.driver.comfort_motor_only"), 400, "INVALID_VEHICLE");
    }
    const { rows: updated } = await query(
      `UPDATE tinulung_drivers
          SET name = $2, vehicle_brand = $3, vehicle_plate = $4,
              vehicle_category = $5, updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [id, name, vehicleBrand, vehiclePlate, vehicleCategory],
    );
    return ok({ driver: serializeDriver(updated[0], { selfOrAdmin: true }) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
