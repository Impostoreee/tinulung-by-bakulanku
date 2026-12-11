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
import {
  applyDriverPhoneChange,
  applyDriverEmailChange,
  createDriverPasswordAccount,
} from "../../../lib/tinulung-driver-profile.js";
import { hasRecentVerifiedOtp, consumeVerifiedOtp } from "../../../lib/tinulung-otp.js";
import { query } from "../../../lib/tinulung-db.js";
import { assertDeviceNotBlocked, recordDeviceSignal, normalizeDeviceSignals } from "../../../lib/tinulung-fake-order.js";

const VEHICLE_TYPES = ["MOTOR", "MOBIL", "PICKUP", "VAN", "BOX", "ENGKEL", "CDD", "FUSO"];
// Kategori kendaraan: 'standard' (semua kendaraan), 'comfort' (motor
// besar: NMAX, PCX, Aerox, ADV, Vario 160, dsb. — hanya MOTOR),
// 'xl' (Mobil XL, maks. 6 penumpang — hanya MOBIL, 11 Des 2026).
// T-Bike Comfort hanya didispatch ke driver MOTOR + comfort; T-Car
// Mobil XL hanya ke driver MOBIL + xl; Mobil Hemat ke semua MOBIL.
const VEHICLE_CATEGORIES = ["standard", "comfort", "xl"];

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
  if (vehicleCategory === "xl" && vehicleType !== "MOBIL") {
    return fail(serverErr(lang, "srv.driver.xl_car_only"), 400, "INVALID_VEHICLE");
  }
  if (!vehicleBrand || !vehiclePlate) {
    return fail(serverErr(lang, "srv.driver.vehicle_required"), 400, "INVALID_VEHICLE");
  }
  // Kata sandi saat pendaftaran (opsional, 11 Des 2026): min 8, maks 128,
  // harus sama dengan konfirmasi. Kata sandi TIDAK disimpan di
  // tinulung_drivers — hash scrypt disimpan di tinulung_users
  // (createDriverPasswordAccount, hanya bila belum ada akun untuk nomor
  // itu). Login kata sandi baru bisa dipakai setelah nomor HP
  // terverifikasi lewat login OTP pertama.
  const password = body.password != null ? String(body.password) : "";
  const passwordConfirm = body.password_confirm != null ? String(body.password_confirm) : "";
  if (password) {
    if (password.length < 8) {
      return fail(serverErr(lang, "srv.driver.password_too_short"), 400, "PASSWORD_TOO_SHORT");
    }
    if (password.length > 128) {
      return fail(serverErr(lang, "srv.driver.password_too_long"), 400, "PASSWORD_TOO_LONG");
    }
    if (password !== passwordConfirm) {
      return fail(serverErr(lang, "srv.driver.password_mismatch"), 400, "PASSWORD_MISMATCH");
    }
  }
  try {
    await assertDeviceNotBlocked(request, body);
    const dup = await query("SELECT id FROM tinulung_drivers WHERE phone = $1 LIMIT 1", [phone]);
    if (dup.rows.length > 0) {
      return fail(serverErr(lang, "srv.driver.phone_duplicate"), 409, "DUPLICATE_PHONE");
    }
    // Verifikasi OTP pendaftaran WAJIB (11 Des 2026, Andrea — tutup celah
    // daftar pakai nomor HP orang lain): nomor harus sudah terverifikasi
    // kode REGISTRATION (migrasi 023) dalam 10 menit terakhir. Tanpa ini,
    // orang asing bisa mendaftar memakai nomor orang lain + mengatur kata
    // sandi, dan kata sandi itu menjadi aktif begitu korban kemudian
    // login OTP (saat itu phone_verified menjadi true).
    const phoneVerified = await hasRecentVerifiedOtp(phone, "REGISTRATION", 10);
    if (!phoneVerified) {
      return fail(serverErr(lang, "srv.driver.phone_not_verified"), 400, "PHONE_NOT_VERIFIED");
    }
    const { rows } = await query(
      `INSERT INTO tinulung_drivers
         (name, phone, email, vehicle_type, vehicle_brand, vehicle_plate, vehicle_category, status, is_online)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',false)
       RETURNING *`,
      [name, phone, email, vehicleType, vehicleBrand, vehiclePlate, vehicleCategory],
    );
    // Akun login (tinulung_users) + kata sandi — best-effort: gagal
    // membuat akun login tidak boleh menggagalkan pendaftaran driver
    // (driver tetap bisa masuk dengan OTP dan mengatur kata sandi
    // setelahnya lewat Edit Profil).
    let passwordSet = false;
    if (password) {
      try {
        const r = await createDriverPasswordAccount({
          driverId: rows[0].id,
          name,
          phone,
          email,
          password,
        });
        passwordSet = r.passwordSet;
      } catch (err) {
        console.error("[tinulung] gagal membuat akun login driver", rows[0].id, err.message);
      }
    }
    // Habiskan kode REGISTRATION yang sudah terverifikasi — kode tidak
    // bisa dipakai untuk pendaftaran kedua dengan nomor yang sama.
    await consumeVerifiedOtp(phone, "REGISTRATION").catch(() => {});
    return ok(
      {
        driver: serializeDriver(rows[0], { selfOrAdmin: true }),
        note: serverErr(lang, "srv.driver.registered_note"),
        password_set: passwordSet,
        password_note:
          password && !passwordSet
            ? serverErr(lang, "srv.driver.password_not_set_exists")
            : null,
      },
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
// (halaman Akun, 11 Des 2026). Aturan Andrea: HANYA email dan nomor HP
// yang bisa diubah, masing-masing WAJIB verifikasi OTP dulu.
//   - email + email_otp_code: kode EMAIL_CHANGE dikirim ke nomor HP
//     sekarang (POST /drivers/me/email-otp).
//   - phone + phone_otp_code: kode PHONE_CHANGE dikirim ke nomor HP
//     BARU (POST /drivers/me/phone-otp).
// Field lain (name, vehicle_*, vehicle_type, status, rating, dsb.)
// DITOLAK 400 — nama/kendaraan hanya-baca (diubah admin/CS), kata
// sandi diubah lewat POST /drivers/me/password, foto profil lewat CS
// (cs@tinulung.web.id). Perubahan nomor HP/email disinkronkan ke akun
// login (tinulung_users) di dalam lib yang sama.
const PATCH_CODE_KEYS = {
  INVALID_PHONE: "srv.otp.invalid_phone",
  PHONE_UNCHANGED: "srv.profile.phone_unchanged",
  PHONE_TAKEN: "srv.profile.phone_taken",
  INVALID_EMAIL: "srv.driver.email_invalid",
  EMAIL_UNCHANGED: "srv.driver.email_unchanged",
  EMAIL_TAKEN: "srv.driver.email_taken",
  NO_PHONE: "srv.driver.no_phone",
  OTP_REQUIRED: "srv.profile.otp_required",
  NO_ACTIVE_CODE: "srv.otp.no_active_code",
  WRONG_CODE: "srv.otp.wrong_code",
  RATE_LIMITED: "srv.otp.too_many_requests",
  INVALID_BODY: "srv.otp.invalid_body",
  NOT_FOUND: "srv.driver.not_found",
};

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
  const ALLOWED = new Set(["email", "email_otp_code", "phone", "phone_otp_code"]);
  for (const key of Object.keys(body ?? {})) {
    if (!ALLOWED.has(key)) {
      return fail(serverErr(lang, "srv.driver.edit_not_allowed"), 400, "INVALID_BODY");
    }
  }
  const hasEmail = body.email !== undefined && body.email !== null && String(body.email).trim() !== "";
  const hasPhone = body.phone !== undefined && body.phone !== null && String(body.phone).trim() !== "";
  if (!hasEmail && !hasPhone) {
    return fail(serverErr(lang, "srv.profile.nothing_to_update"), 400, "NOTHING_TO_UPDATE");
  }
  try {
    let updated = null;
    if (hasEmail) {
      updated = await applyDriverEmailChange(id, {
        email: body.email,
        otpCode: body.email_otp_code,
      });
    }
    if (hasPhone) {
      updated = await applyDriverPhoneChange(id, {
        phone: body.phone,
        otpCode: body.phone_otp_code,
      });
    }
    return ok({ driver: serializeDriver(updated, { selfOrAdmin: true }) });
  } catch (err) {
    if (err && err.status) {
      const key = PATCH_CODE_KEYS[err.code];
      return fail(
        key ? serverErr(lang, key) : err.message,
        err.status,
        err.code ?? null,
      );
    }
    return dbErrorResponse(err, lang);
  }
}
