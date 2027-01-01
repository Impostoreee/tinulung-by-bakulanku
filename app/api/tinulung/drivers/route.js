// POST /api/tinulung/drivers — pendaftaran driver baru (status PENDING,
// menunggu verifikasi admin). Nomor HP dinormalisasi ke E.164 (+62).
// Sukses langsung membuat sesi DRIVER (cookie httpOnly) supaya driver
// baru bisa lanjut unggah dokumen tanpa masuk ulang — OTP pendaftaran
// yang sudah terverifikasi adalah bukti kepemilikan nomor yang sama
// kuatnya dengan login OTP.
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
  ensureDriverLoginAccount,
} from "../../../lib/tinulung-driver-profile.js";
import {
  getDriver,
  getSession,
  isAdmin,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../lib/tinulung-auth.js";
import { consumeRegistrationProof, isRegistrationProofToken } from "../../../lib/tinulung-otp.js";
import { driverRegistrationVehicleError } from "../../../lib/tinulung-driver-registration.js";
import { query, withTransaction } from "../../../lib/tinulung-db.js";
import { assertDeviceNotBlocked, recordDeviceSignal, normalizeDeviceSignals } from "../../../lib/tinulung-fake-order.js";

// Jenis kendaraan pendaftaran baru hanya MOTOR/MOBIL sejak 1 Jan 2027:
// kendaraan besar T-Delivere (PICKUP/VAN/BOX/ENGKEL/CDD/FUSO) ditutup
// sementara, ditegakkan di server lewat konstanta bersama
// tinulung-driver-registration.js (halaman Daftar membaca yang sama).
// Driver kendaraan besar yang sudah terdaftar tidak disentuh.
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
  // Email disimpan huruf kecil (sama seperti ganti email di Edit
  // Profil) supaya unik lower(email) di migrasi 045 konsisten.
  const email = body.email ? String(body.email).trim().toLowerCase() : null;
  const vehicleType = String(body.vehicle_type ?? "").trim().toUpperCase();
  const vehicleBrand = String(body.vehicle_brand ?? "").trim();
  const vehiclePlate = String(body.vehicle_plate ?? "").trim().toUpperCase();
  const vehicleCategory = String(body.vehicle_category ?? "standard").trim().toLowerCase();
  if (!name) return fail(serverErr(lang, "srv.driver.name_required"), 400, "INVALID_BODY");
  if (!phone) return fail(serverErr(lang, "srv.driver.phone_invalid"), 400, "INVALID_PHONE");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fail(serverErr(lang, "srv.driver.email_invalid"), 400, "INVALID_EMAIL");
  }
  const vehicleError = driverRegistrationVehicleError(vehicleType);
  if (vehicleError === "closed") {
    return fail(serverErr(lang, "srv.driver.vehicle_type_closed"), 400, "VEHICLE_TYPE_CLOSED");
  }
  if (vehicleError) {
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
  // (ensureDriverLoginAccount; tidak pernah menimpa kata sandi akun
  // yang sudah ada). OTP pendaftaran sudah membuktikan nomor HP, jadi
  // phone_verified langsung true dan login kata sandi bisa dipakai
  // sesudahnya tanpa login OTP dulu.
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
    // Bukti OTP pendaftaran WAJIB berupa token sekali pakai (audit 2,
    // migrasi 052): token acak diterbitkan saat OTP REGISTRATION
    // terverifikasi, terikat nomor + purpose, kedaluwarsa 10 menit.
    // Tanpa token / token nomor lain / kedaluwarsa / sudah dipakai
    // ditolak — bukti "nomor ini baru saja terverifikasi" saja tidak
    // lagi cukup, jadi orang lain tidak bisa menumpang verifikasi
    // korban untuk mendaftar + mengatur kata sandi atas nomor itu.
    // Konsumsi token + cek duplikat + INSERT driver satu transaksi:
    // duplikat/bentrok membatalkan transaksi sehingga token pulih
    // (tidak terbakar), dan dua pendaftaran bersamaan dengan token
    // yang sama hanya satu yang menang.
    const registrationToken = body.registration_token;
    if (!isRegistrationProofToken(registrationToken)) {
      return fail(serverErr(lang, "srv.driver.phone_not_verified"), 400, "PHONE_NOT_VERIFIED");
    }
    const driverRow = await withTransaction(async (client) => {
      const consumed = await consumeRegistrationProof(client, {
        phone,
        token: registrationToken,
      });
      if (!consumed) {
        const err = new Error("PHONE_NOT_VERIFIED");
        err.code = "PHONE_NOT_VERIFIED";
        throw err;
      }
      // Cek duplikat SETELAH token terbukti (pola pendaftaran
      // merchant) supaya keberadaan nomor/email orang lain tidak
      // bisa diintip tanpa membuktikan kepemilikan nomor pendaftar.
      const dup = await client.query("SELECT id FROM tinulung_drivers WHERE phone = $1 LIMIT 1", [phone]);
      if (dup.rows.length > 0) {
        const err = new Error("DUPLICATE_PHONE");
        err.code = "DUPLICATE_PHONE";
        throw err;
      }
      if (email) {
        const dupEmail = await client.query(
          "SELECT id FROM tinulung_drivers WHERE lower(email) = $1 LIMIT 1",
          [email],
        );
        if (dupEmail.rows.length > 0) {
          const err = new Error("EMAIL_TAKEN");
          err.code = "EMAIL_TAKEN";
          throw err;
        }
      }
      // Nomor yang sudah jadi akun MERCHANT tidak bisa sekaligus jadi
      // driver (satu nomor = satu peran portal). Akun CUSTOMER dengan
      // nomor ini BOLEH: token membuktikan kepemilikan nomor, dan
      // akun itu menjadi DRIVER — persis perilaku login OTP.
      const existingUser = await client.query(
        "SELECT role FROM tinulung_users WHERE phone = $1 ORDER BY created_at ASC, id ASC LIMIT 1",
        [phone],
      );
      if (existingUser.rows[0]?.role === "MERCHANT") {
        const err = new Error("PHONE_MERCHANT_ACCOUNT");
        err.code = "PHONE_MERCHANT_ACCOUNT";
        throw err;
      }
      const { rows } = await client.query(
        `INSERT INTO tinulung_drivers
           (name, phone, email, vehicle_type, vehicle_brand, vehicle_plate, vehicle_category, status, is_online)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',false)
         RETURNING *`,
        [name, phone, email, vehicleType, vehicleBrand, vehiclePlate, vehicleCategory],
      );
      return rows[0];
    });
    // Akun login (tinulung_users) + sesi DRIVER langsung: driver baru
    // lanjut unggah dokumen tanpa masuk ulang (sebelumnya pendaftaran
    // tidak membuat sesi, sehingga /dokumen dialihkan middleware ke
    // /masuk). OTP pendaftaran yang terverifikasi adalah bukti
    // kepemilikan nomor yang sama dengan login OTP, jadi menerbitkan
    // sesi untuk akun nomor itu aman — termasuk akun CUSTOMER lama
    // dengan nomor yang sama (login OTP pun akan masuk ke akun itu
    // dan mengubah perannya jadi DRIVER). phone_verified langsung
    // true; kata sandi hanya diisi bila akun belum punya kata sandi.
    // Best-effort: gagal membuat akun/sesi tidak menggagalkan
    // pendaftaran (driver tetap bisa masuk dengan OTP); klien
    // diarahkan ke /masuk bila session_created false.
    let passwordSet = false;
    let sessionTokens = null;
    let loginUser = null;
    try {
      const r = await ensureDriverLoginAccount({
        driverId: driverRow.id,
        name,
        phone,
        email,
        password,
      });
      passwordSet = r.passwordSet;
      loginUser = r.user;
      if (loginUser) {
        const meta = requestMeta(request);
        sessionTokens = await createSession({
          userId: loginUser.id,
          role: "DRIVER",
          driverId: driverRow.id,
          userAgent: meta.userAgent,
          ip: meta.ip,
          ...normalizeDeviceSignals(body),
        });
      }
    } catch (err) {
      // Akun/perangkat terblokir: jujur 403 (baris driver sudah
      // tercatat, tapi tidak ada sesi yang diterbitkan).
      if (err && err.code === "ACCOUNT_BLOCKED") throw err;
      console.error("[tinulung] gagal membuat akun/sesi driver baru", driverRow.id, err.message);
      sessionTokens = null;
    }
    // Token bukti sudah dikonsumsi atomik bersama INSERT di atas —
    // tidak ada langkah consume terpisah yang bisa gagal diam-diam.
    const res = ok(
      {
        driver: serializeDriver(driverRow, { selfOrAdmin: true }),
        user: loginUser
          ? publicUser({ ...loginUser, driver_id: driverRow.id })
          : null,
        session_created: Boolean(sessionTokens),
        note: serverErr(lang, "srv.driver.registered_note"),
        password_set: passwordSet,
        password_note:
          password && !passwordSet
            ? serverErr(lang, "srv.driver.password_not_set_exists")
            : null,
      },
      201,
    );
    return sessionTokens ? attachSessionCookies(res, sessionTokens) : res;
  } catch (err) {
    if (err.code === "PHONE_NOT_VERIFIED") {
      return fail(serverErr(lang, "srv.driver.phone_not_verified"), 400, "PHONE_NOT_VERIFIED");
    }
    if (err.code === "DUPLICATE_PHONE") {
      return fail(serverErr(lang, "srv.driver.phone_duplicate"), 409, "DUPLICATE_PHONE");
    }
    if (err.code === "EMAIL_TAKEN") {
      return fail(serverErr(lang, "srv.driver.email_taken"), 409, "EMAIL_TAKEN");
    }
    if (err.code === "PHONE_MERCHANT_ACCOUNT") {
      return fail(serverErr(lang, "srv.driver.phone_merchant_account"), 409, "PHONE_MERCHANT_ACCOUNT");
    }
    // Balapan pendaftaran bersamaan: indeks unik nomor/email driver
    // (migrasi 045) — jawab 409 yang jujur sesuai kolom yang bentrok,
    // bukan 500 dan bukan pesan nomor untuk bentrok email.
    if (err.code === "23505") {
      if (String(err.constraint || "").includes("email")) {
        return fail(serverErr(lang, "srv.driver.email_taken"), 409, "EMAIL_TAKEN");
      }
      return fail(serverErr(lang, "srv.driver.phone_duplicate"), 409, "DUPLICATE_PHONE");
    }
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request) {
  const lang = await getServerLang();
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? params.get("driver_id");
  if (!id) return fail(serverErr(lang, "srv.driver.id_required"), 400, "INVALID_BODY");
  try {
    const driver = await getDriver(request);
    const selfOrAdmin = await isAdmin(request) || (driver && driver.id === id);
    if (!selfOrAdmin) {
      return fail(serverErr(lang, "srv.driver.forbidden_profile"), 403, "FORBIDDEN");
    }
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
//     BARU (POST /drivers/me/phone-otp) + bukti nomor lama:
//     phone_old_otp_code (kode ke nomor lama) ATAU current_password
//     (audit 10). Sesudah ganti nomor/email sesi lain dicabut dan
//     kontak lama dinotifikasi; hasil notifikasi jujur di respons
//     (old_contact_notified).
// Field lain (name, vehicle_*, vehicle_type, status, rating, dsb.)
// DITOLAK 400 — KECUALI sinyal perangkat device_id/device_fingerprint
// yang disisipkan apiFetch ke semua body non-GET: keduanya diizinkan
// dan diabaikan (audit 3; sebelumnya ganti email/nomor dari UI selalu
// ditolak 400 karena field perangkat itu). — nama/kendaraan hanya-baca (diubah admin/CS), kata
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
  OLD_PHONE_PROOF_REQUIRED: "srv.driver.old_phone_proof_required",
  WRONG_CURRENT_PASSWORD: "srv.driver.wrong_current_password",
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
  let driver;
  try {
    driver = await getDriver(request);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
  if (!driver || driver.id !== id) {
    return fail(serverErr(lang, "srv.driver.forbidden_profile"), 403, "FORBIDDEN");
  }
  const body = await readJson(request);
  const ALLOWED = new Set([
    "email", "email_otp_code",
    "phone", "phone_otp_code", "phone_old_otp_code", "current_password",
    // Sinyal perangkat dari apiFetch — diizinkan, diabaikan (audit 3).
    "device_id", "device_fingerprint",
  ]);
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
    const session = await getSession(request).catch(() => null);
    const currentSessionId = session?.session?.id ?? null;
    let result = null;
    if (hasEmail) {
      result = await applyDriverEmailChange(id, {
        email: body.email,
        otpCode: body.email_otp_code,
        currentSessionId,
      });
    }
    if (hasPhone) {
      result = await applyDriverPhoneChange(id, {
        phone: body.phone,
        otpCode: body.phone_otp_code,
        oldOtpCode: body.phone_old_otp_code,
        currentPassword: body.current_password,
        currentSessionId,
      });
    }
    return ok({
      driver: serializeDriver(result.driver, { selfOrAdmin: true }),
      sessions_revoked: result.sessions_revoked ?? 0,
      old_contact_notified: result.old_contact_notified ?? false,
      notification_channels: result.notification_channels ?? [],
    });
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
