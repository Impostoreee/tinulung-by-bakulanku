// Ubah data login driver Tinulung (Edit Profil, 11 Des 2026).
//
// Aturan Andrea: Edit Profil HANYA boleh mengubah email, kata sandi,
// dan nomor telepon. Nama + kendaraan hanya-baca (diubah admin/CS).
// Foto profil TIDAK BISA diganti di aplikasi — ganti foto lewat CS
// (mailto cs@tinulung.web.id, lihat dashboard).
//
// Model akun: identitas driver di tinulung_drivers; akun login di
// tinulung_users (ditautkan lewat drivers.user_id, dibuat saat login
// OTP pertama). Kata sandi TIDAK disimpan di tinulung_drivers —
// password_hash sudah ada di tinulung_users (scrypt, migrasi 002);
// driver yang selama ini hanya login OTP punya password_hash NULL.
// Perubahan nomor HP / email WAJIB menyinkronkan kedua tabel supaya
// login OTP, login kata sandi, dan login email tetap satu akun.
//
//   1. Nomor HP berubah -> WAJIB OTP ke nomor BARU (purpose
//      'PHONE_CHANGE', migrasi 015 — pola yang sama dengan ubah profil
//      pelanggan). Kode benar -> nomor baru tersimpan di KEDUA tabel +
//      phone_verified = true. Nomor yang belum terverifikasi TIDAK
//      PERNAH tersimpan.
//   2. Email berubah -> WAJIB OTP ke nomor HP SEKARANG (purpose
//      'EMAIL_CHANGE', migrasi 021). Kode membuktikan PEMILIK AKUN
//      menyetujui pergantian — BUKAN bukti kepemilikan alamat email
//      baru, karena aplikasi belum punya pengiriman email (tidak ada
//      helper kirim email di repo Tinulung). Bila suatu saat ada
//      pengiriman email, ganti langkah ini dengan kode ke email baru.
//      Email baru tersimpan di KEDUA tabel; email_verified di
//      tinulung_users direset false (alamat baru belum terbukti).
//   3. Kata sandi dibuat/diganti -> verifikasi dengan kata sandi LAMA
//      (bila sudah ada) ATAU kode OTP ke nomor HP sekarang (purpose
//      'PASSWORD_RESET' — alur yang sama dengan lupa kata sandi).
//      Sesi aktif TIDAK dicabut (driver tetap masuk); alur lupa kata
//      sandi publik tetap mencabut semua sesi (tinulung-password-reset.js).
//
// Keamanan:
//   - Hanya driver pemilik profil (driver_id dari sesi server).
//   - Satu nomor HP = satu driver dan satu akun: nomor/email yang sudah
//     dipakai pihak lain ditolak 409 (pesan wajar, tanpa membocorkan
//     akun mana). Dijaga dua lapis: cek eksplisit + unique index
//     (23505 dipetakan ke 409).
//   - Akun login saat pendaftaran (ensureDriverLoginAccount): OTP
//     pendaftaran sudah membuktikan kepemilikan nomor, jadi akun
//     tinulung_users dibuat/ditautkan seperti login OTP
//     (findOrCreateUserByPhone) dengan phone_verified = true dan
//     sesi DRIVER langsung diterbitkan route pendaftaran.
//     password_hash TIDAK PERNAH ditimpa bila akun sudah punya kata
//     sandi; kata sandi pendaftaran hanya mengisi akun yang belum
//     punya kata sandi (setara mengatur kata sandi setelah login
//     OTP dengan nomor yang terbukti miliknya).
import { query, withTransaction } from "./tinulung-db.js";
import { normalizePhone, maskPhone } from "./tinulung-helpers.js";
import { hashPassword, verifyPassword, findOrCreateUserByPhone } from "./tinulung-auth.js";
import { requestOtp, verifyOtp, OTP_TTL_SECONDS } from "./tinulung-otp.js";
import {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
} from "./tinulung-password-reset.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function profileError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

async function loadDriver(driverId) {
  const { rows } = await query(
    "SELECT * FROM tinulung_drivers WHERE id = $1 LIMIT 1",
    [driverId],
  );
  const driver = rows[0] ?? null;
  if (!driver) {
    throw profileError("Driver tidak ditemukan. Masuk lagi.", 404, "NOT_FOUND");
  }
  return driver;
}

async function loadLinkedUser(driver) {
  if (!driver.user_id) return null;
  const { rows } = await query(
    "SELECT * FROM tinulung_users WHERE id = $1 LIMIT 1",
    [driver.user_id],
  );
  return rows[0] ?? null;
}

function validateEmail(raw) {
  const email = String(raw ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw profileError("Email tidak valid.", 400, "INVALID_EMAIL");
  }
  return email;
}

function validateNewPassword(password, passwordConfirm, oldHash) {
  const pw = String(password ?? "");
  const confirm = String(passwordConfirm ?? "");
  if (pw.length < MIN_PASSWORD_LENGTH) {
    throw profileError(
      `Kata sandi baru minimal ${MIN_PASSWORD_LENGTH} karakter.`,
      400,
      "PASSWORD_TOO_SHORT",
    );
  }
  if (pw.length > MAX_PASSWORD_LENGTH) {
    throw profileError("Kata sandi baru terlalu panjang (maks 128 karakter).", 400, "PASSWORD_TOO_LONG");
  }
  if (pw !== confirm) {
    throw profileError("Konfirmasi kata sandi tidak cocok.", 400, "PASSWORD_MISMATCH");
  }
  if (oldHash && verifyPassword(pw, oldHash)) {
    throw profileError(
      "Kata sandi baru tidak boleh sama dengan kata sandi lama.",
      400,
      "PASSWORD_SAME_AS_OLD",
    );
  }
  return pw;
}

// ---------- Nomor HP ----------

// Langkah 1 — minta kode verifikasi ke nomor HP BARU.
// Mengembalikan { phone, masked_phone, expires_in } — TIDAK PERNAH
// mengembalikan kode.
export async function requestDriverPhoneChangeOtp(driverId, rawPhone, { ip = null } = {}) {
  const driver = await loadDriver(driverId);
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    throw profileError(
      "Nomor HP tidak valid (contoh: 812xxxx atau +62812xxxx).",
      400,
      "INVALID_PHONE",
    );
  }
  if (driver.phone && driver.phone === phone) {
    throw profileError("Nomor HP itu sudah terdaftar di akun ini.", 400, "PHONE_UNCHANGED");
  }
  const takenDriver = await query(
    "SELECT id FROM tinulung_drivers WHERE phone = $1 AND id <> $2 LIMIT 1",
    [phone, driverId],
  );
  if (takenDriver.rows.length > 0) {
    throw profileError("Nomor HP itu sudah dipakai akun lain.", 409, "PHONE_TAKEN");
  }
  const takenUser = await query(
    "SELECT id FROM tinulung_users WHERE phone = $1 AND id <> $2 LIMIT 1",
    [phone, driver.user_id ?? ""],
  );
  if (takenUser.rows.length > 0) {
    throw profileError("Nomor HP itu sudah dipakai akun lain.", 409, "PHONE_TAKEN");
  }
  await requestOtp(phone, "PHONE_CHANGE", { ip });
  return { phone, masked_phone: maskPhone(phone), expires_in: OTP_TTL_SECONDS };
}

// Langkah 2 — terapkan nomor HP baru (OTP PHONE_CHANGE wajib).
// Mengembalikan baris tinulung_drivers yang sudah diperbarui.
export async function applyDriverPhoneChange(driverId, { phone, otpCode }) {
  const driver = await loadDriver(driverId);
  const newPhone = normalizePhone(phone);
  if (!newPhone) {
    throw profileError(
      "Nomor HP tidak valid (contoh: 812xxxx atau +62812xxxx).",
      400,
      "INVALID_PHONE",
    );
  }
  if (driver.phone && driver.phone === newPhone) {
    throw profileError("Nomor HP itu sudah terdaftar di akun ini.", 400, "PHONE_UNCHANGED");
  }
  const code = String(otpCode ?? "").replace(/\D/g, "");
  if (code.length !== 6) {
    throw profileError(
      "Masukkan kode verifikasi 6 digit yang dikirim ke nomor HP baru.",
      400,
      "OTP_REQUIRED",
    );
  }
  // verifyOtp melempar INVALID_BODY / NO_ACTIVE_CODE / WRONG_CODE /
  // RATE_LIMITED dengan pesan yang sudah aman ditampilkan.
  await verifyOtp(newPhone, code, "PHONE_CHANGE");
  try {
    const updated = await withTransaction(async (client) => {
      const takenDriver = await client.query(
        "SELECT id FROM tinulung_drivers WHERE phone = $1 AND id <> $2 LIMIT 1",
        [newPhone, driverId],
      );
      if (takenDriver.rows.length > 0) {
        throw profileError("Nomor HP itu sudah dipakai akun lain.", 409, "PHONE_TAKEN");
      }
      if (driver.user_id) {
        const takenUser = await client.query(
          "SELECT id FROM tinulung_users WHERE phone = $1 AND id <> $2 LIMIT 1",
          [newPhone, driver.user_id],
        );
        if (takenUser.rows.length > 0) {
          throw profileError("Nomor HP itu sudah dipakai akun lain.", 409, "PHONE_TAKEN");
        }
      }
      const { rows } = await client.query(
        `UPDATE tinulung_drivers
            SET phone = $2, updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [driverId, newPhone],
      );
      if (driver.user_id) {
        await client.query(
          `UPDATE tinulung_users
              SET phone = $2, phone_verified = true, updated_at = now()
            WHERE id = $1`,
          [driver.user_id, newPhone],
        );
      }
      return rows[0];
    });
    return updated;
  } catch (err) {
    if (err && err.code === "PHONE_TAKEN") throw err;
    if (err && err.code === "23505") {
      throw profileError("Nomor HP itu sudah dipakai akun lain.", 409, "PHONE_TAKEN");
    }
    throw err;
  }
}

// ---------- Email ----------

// Langkah 1 — minta kode verifikasi ganti email. Kode dikirim lewat
// WhatsApp ke nomor HP driver yang SEKARANG (bukan ke email baru).
// Mengembalikan { email, masked_phone, expires_in }.
export async function requestDriverEmailChangeOtp(driverId, rawEmail, { ip = null } = {}) {
  const driver = await loadDriver(driverId);
  const email = validateEmail(rawEmail);
  if (driver.email && driver.email.toLowerCase() === email) {
    throw profileError("Email itu sudah terdaftar di akun ini.", 400, "EMAIL_UNCHANGED");
  }
  const takenDriver = await query(
    "SELECT id FROM tinulung_drivers WHERE lower(email) = $1 AND id <> $2 LIMIT 1",
    [email, driverId],
  );
  if (takenDriver.rows.length > 0) {
    throw profileError("Email itu sudah dipakai akun lain.", 409, "EMAIL_TAKEN");
  }
  const takenUser = await query(
    "SELECT id FROM tinulung_users WHERE lower(email) = $1 AND id <> $2 LIMIT 1",
    [email, driver.user_id ?? ""],
  );
  if (takenUser.rows.length > 0) {
    throw profileError("Email itu sudah dipakai akun lain.", 409, "EMAIL_TAKEN");
  }
  if (!driver.phone) {
    throw profileError(
      "Akun ini belum punya nomor HP terdaftar untuk menerima kode verifikasi.",
      400,
      "NO_PHONE",
    );
  }
  await requestOtp(driver.phone, "EMAIL_CHANGE", { ip });
  return { email, masked_phone: maskPhone(driver.phone), expires_in: OTP_TTL_SECONDS };
}

// Langkah 2 — terapkan email baru (OTP EMAIL_CHANGE wajib, kode dikirim
// ke nomor HP sekarang). Mengembalikan baris tinulung_drivers yang
// sudah diperbarui.
export async function applyDriverEmailChange(driverId, { email, otpCode }) {
  const driver = await loadDriver(driverId);
  const newEmail = validateEmail(email);
  if (driver.email && driver.email.toLowerCase() === newEmail) {
    throw profileError("Email itu sudah terdaftar di akun ini.", 400, "EMAIL_UNCHANGED");
  }
  const code = String(otpCode ?? "").replace(/\D/g, "");
  if (code.length !== 6) {
    throw profileError(
      "Masukkan kode verifikasi 6 digit yang dikirim ke nomor HP kamu.",
      400,
      "OTP_REQUIRED",
    );
  }
  if (!driver.phone) {
    throw profileError(
      "Akun ini belum punya nomor HP terdaftar untuk menerima kode verifikasi.",
      400,
      "NO_PHONE",
    );
  }
  await verifyOtp(driver.phone, code, "EMAIL_CHANGE");
  try {
    const updated = await withTransaction(async (client) => {
      const takenDriver = await client.query(
        "SELECT id FROM tinulung_drivers WHERE lower(email) = $1 AND id <> $2 LIMIT 1",
        [newEmail, driverId],
      );
      if (takenDriver.rows.length > 0) {
        throw profileError("Email itu sudah dipakai akun lain.", 409, "EMAIL_TAKEN");
      }
      if (driver.user_id) {
        const takenUser = await client.query(
          "SELECT id FROM tinulung_users WHERE lower(email) = $1 AND id <> $2 LIMIT 1",
          [newEmail, driver.user_id],
        );
        if (takenUser.rows.length > 0) {
          throw profileError("Email itu sudah dipakai akun lain.", 409, "EMAIL_TAKEN");
        }
      }
      const { rows } = await client.query(
        `UPDATE tinulung_drivers
            SET email = $2, updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [driverId, newEmail],
      );
      if (driver.user_id) {
        // Alamat baru belum terbukti milik driver (kode verifikasi
        // dikirim ke HP, bukan ke email) — email_verified direset false.
        await client.query(
          `UPDATE tinulung_users
              SET email = $2, email_verified = false, updated_at = now()
            WHERE id = $1`,
          [driver.user_id, newEmail],
        );
      }
      return rows[0];
    });
    return updated;
  } catch (err) {
    if (err && err.code === "EMAIL_TAKEN") throw err;
    if (err && err.code === "23505") {
      throw profileError("Email itu sudah dipakai akun lain.", 409, "EMAIL_TAKEN");
    }
    throw err;
  }
}

// ---------- Kata sandi ----------

// Langkah 1 — minta kode verifikasi untuk buat/ganti kata sandi.
// Kode (purpose PASSWORD_RESET) dikirim ke nomor HP sekarang.
export async function requestDriverPasswordOtp(driverId, { ip = null } = {}) {
  const driver = await loadDriver(driverId);
  if (!driver.phone) {
    throw profileError(
      "Akun ini belum punya nomor HP terdaftar untuk menerima kode verifikasi.",
      400,
      "NO_PHONE",
    );
  }
  await requestOtp(driver.phone, "PASSWORD_RESET", { ip });
  return { masked_phone: maskPhone(driver.phone), expires_in: OTP_TTL_SECONDS };
}

// Buat/ganti kata sandi driver. Verifikasi: kata sandi lama (bila driver
// sudah punya kata sandi) ATAU kode OTP yang dikirim ke nomor HP
// sekarang. Salah satu wajib diisi. Sesi aktif tidak dicabut.
// Mengembalikan { password_set: true, had_password: boolean }.
export async function setDriverPassword(driverId, { currentPassword, otpCode, password, passwordConfirm }) {
  const driver = await loadDriver(driverId);
  const user = await loadLinkedUser(driver);
  if (!user) {
    throw profileError("Akun tidak ditemukan. Masuk lagi.", 401, "UNAUTHORIZED");
  }
  const oldHash = user.password_hash ?? null;
  const newPw = validateNewPassword(password, passwordConfirm, oldHash);
  const oldPw = String(currentPassword ?? "");
  const code = String(otpCode ?? "").replace(/\D/g, "");
  if (oldPw) {
    if (!oldHash || !verifyPassword(oldPw, oldHash)) {
      throw profileError("Kata sandi lama salah.", 401, "WRONG_CURRENT_PASSWORD");
    }
  } else if (code) {
    if (code.length !== 6) {
      throw profileError(
        "Masukkan kode verifikasi 6 digit yang dikirim ke nomor HP kamu.",
        400,
        "OTP_REQUIRED",
      );
    }
    if (!driver.phone) {
      throw profileError(
        "Akun ini belum punya nomor HP terdaftar untuk menerima kode verifikasi.",
        400,
        "NO_PHONE",
      );
    }
    await verifyOtp(driver.phone, code, "PASSWORD_RESET");
  } else {
    throw profileError(
      "Verifikasi dulu dengan kata sandi lama atau kode OTP yang dikirim ke nomor HP kamu.",
      400,
      "VERIFICATION_REQUIRED",
    );
  }
  await query(
    "UPDATE tinulung_users SET password_hash = $1, updated_at = now() WHERE id = $2",
    [hashPassword(newPw), user.id],
  );
  return { password_set: true, had_password: Boolean(oldHash) };
}

// ---------- Akun login saat pendaftaran ----------

// Siapkan akun login (tinulung_users) untuk driver yang baru
// mendaftar. Dipakai POST /drivers SETELAH OTP pendaftaran
// terverifikasi dan baris tinulung_drivers dibuat — route lalu
// menerbitkan sesi DRIVER supaya driver langsung bisa unggah
// dokumen tanpa masuk ulang.
//   - Akun dicari/dibuat persis seperti login OTP
//     (findOrCreateUserByPhone): phone_verified = true (OTP
//     pendaftaran sudah membuktikan nomor), peran menjadi DRIVER
//     (akun CUSTOMER lama dengan nomor yang sama ikut menjadi
//     DRIVER — perilaku yang sama dengan login OTP), dan
//     tinulung_drivers.user_id ditautkan. Klaim nomor belum
//     terverifikasi milik akun pelanggan lain dilepaskan dulu oleh
//     findOrCreateUserByPhone (audit #5), jadi sesi tidak pernah
//     diterbitkan untuk akun yang nomornya hanya diklaim tanpa
//     bukti.
//   - Akun MERCHANT tidak disentuh (route menolak pendaftaran
//     sebelum baris driver dibuat); di sini tetap dijaga sebagai
//     lapis kedua: kembalikan user null, tanpa sesi.
//   - Kata sandi pendaftaran hanya mengisi akun yang BELUM punya
//     password_hash (UPDATE ... WHERE password_hash IS NULL) —
//     kata sandi akun yang sudah ada tidak pernah ditimpa.
//   - Email pendaftaran disalin ke akun login hanya bila akun
//     belum punya email dan alamat itu belum dipakai akun lain
//     (email_verified tetap false — alamat belum terbukti).
// Mengembalikan { user, passwordSet }.
export async function ensureDriverLoginAccount({ driverId, name, phone, email, password }) {
  const { user } = await findOrCreateUserByPhone(phone, name);
  if (!user || user.role === "MERCHANT") {
    return { user: null, passwordSet: false, skipped: "MERCHANT_ACCOUNT" };
  }
  // findOrCreateUserByPhone menautkan driver berdasarkan nomor;
  // pastikan baris driver yang baru dibuat ini yang tertaut.
  await query("UPDATE tinulung_drivers SET user_id = $1 WHERE id = $2", [user.id, driverId]);
  let passwordSet = false;
  const pw = String(password ?? "");
  if (pw && !user.password_hash) {
    const { rows } = await query(
      `UPDATE tinulung_users
          SET password_hash = $1, updated_at = now()
        WHERE id = $2 AND password_hash IS NULL
        RETURNING id`,
      [hashPassword(pw), user.id],
    );
    passwordSet = rows.length > 0;
  }
  if (email && !user.email) {
    const mail = String(email).trim().toLowerCase();
    const taken = await query(
      "SELECT id FROM tinulung_users WHERE lower(email) = $1 AND id <> $2 LIMIT 1",
      [mail, user.id],
    );
    if (!taken.rows.length) {
      try {
        const { rows } = await query(
          `UPDATE tinulung_users
              SET email = $1, updated_at = now()
            WHERE id = $2 AND email IS NULL
            RETURNING email`,
          [mail, user.id],
        );
        if (rows.length > 0) user.email = rows[0].email;
      } catch (err) {
        // Balapan email unik (23505): email akun login dibiarkan
        // kosong, pendaftaran + sesi tetap jalan.
        if (!err || err.code !== "23505") throw err;
      }
    }
  }
  return { user, passwordSet };
}
