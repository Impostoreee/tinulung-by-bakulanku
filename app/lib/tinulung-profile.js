// Ubah profil pelanggan Tinulung (PATCH /api/tinulung/auth/me).
//
//   1. Nama saja berubah  -> simpan langsung, tanpa OTP.
//   2. Nomor HP berubah   -> WAJIB verifikasi dulu: kirim kode OTP 6 digit
//      ke nomor BARU lewat POST /auth/me/phone-otp (purpose
//      'PHONE_CHANGE', migrasi 015 — hash, 5 menit, cooldown 60 detik,
//      maks 5 percobaan, sekali pakai, aturan yang sama dengan OTP login
//      / reset), lalu PATCH dengan { name, phone, otp_code }. Kode benar
//      -> nomor baru tersimpan + phone_verified = true. Kode salah /
//      kedaluwarsa -> nomor lama tetap, tidak ada yang berubah.
//   Nomor yang BELUM terverifikasi TIDAK PERNAH tersimpan.
//
// Aturan:
//   - Hanya pelanggan (requireCustomer) dan hanya profilnya sendiri
//     (user_id dari sesi server — anti-IDOR).
//   - Nama (bila dikirim): min. 2, maks. 100 karakter.
//   - Nomor HP (bila dikirim): mengikuti normalizePhone yang sama dengan
//     pendaftaran (08/+62, min. 9 digit efektif).
//   - Satu nomor HP = satu akun: nomor yang sudah dipakai akun lain
//     ditolak 409 PHONE_TAKEN (pesan wajar, tanpa membocorkan akun mana).
//     Dijaga dua lapis: cek eksplisit + partial unique index
//     idx_tinulung_users_phone_unique (23505 dipetakan ke 409).
//   - Email dan kata sandi TIDAK bisa diubah dari sini (email = "Ganti
//     email" yang ber-badge "Segera"; kata sandi = alur reset OTP di
//     halaman Keamanan Akun).
import { query, withTransaction } from "./tinulung-db.js";
import { normalizePhone, maskPhone } from "./tinulung-helpers.js";
import { publicUser } from "./tinulung-auth.js";
import { requestOtp, verifyOtp, OTP_TTL_SECONDS } from "./tinulung-otp.js";

export const PROFILE_NAME_MIN = 2;
export const PROFILE_NAME_MAX = 100;

function profileError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function validateName(raw) {
  const name = String(raw ?? "").trim();
  if (name.length < PROFILE_NAME_MIN || name.length > PROFILE_NAME_MAX) {
    throw profileError(
      `Nama lengkap minimal ${PROFILE_NAME_MIN} karakter (maks ${PROFILE_NAME_MAX}).`,
      400,
      "INVALID_NAME",
    );
  }
  return name;
}

// Langkah 1 — minta kode verifikasi ke nomor HP BARU.
// Melempar 400 INVALID_PHONE / PHONE_UNCHANGED, 409 PHONE_TAKEN, atau
// error OTP (RATE_LIMITED / COOLDOWN / OTP_SEND_FAILED /
// OTP_NOT_CONFIGURED) dengan pesan yang sudah aman ditampilkan.
// Mengembalikan { phone, masked_phone, expires_in } — TIDAK PERNAH
// mengembalikan kode.
export async function requestPhoneChangeOtp(userId, rawPhone, { ip = null } = {}) {
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    throw profileError(
      "Nomor HP tidak valid (contoh: 812xxxx atau +62812xxxx).",
      400,
      "INVALID_PHONE",
    );
  }
  const { rows } = await query(
    "SELECT phone FROM tinulung_users WHERE id = $1 LIMIT 1",
    [userId],
  );
  const current = rows[0]?.phone ?? null;
  if (current && current === phone) {
    throw profileError(
      "Nomor HP itu sudah terdaftar di akun ini.",
      400,
      "PHONE_UNCHANGED",
    );
  }
  const taken = await query(
    "SELECT id FROM tinulung_users WHERE phone = $1 AND id <> $2 LIMIT 1",
    [phone, userId],
  );
  if (taken.rows.length > 0) {
    throw profileError("Nomor HP itu sudah dipakai akun lain.", 409, "PHONE_TAKEN");
  }
  await requestOtp(phone, "PHONE_CHANGE", { ip });
  return { phone, masked_phone: maskPhone(phone), expires_in: OTP_TTL_SECONDS };
}

// Langkah 2 — simpan nama dan/atau nomor HP.
// body: { name?, phone?, otpCode? } — name/phone yang tidak dikirim
// dibiarkan apa adanya. Nomor HP kosong ("") dianggap tidak dikirim.
// Mengembalikan { user, phone_changed }.
export async function updateProfile(userId, { name, phone, otpCode }) {
  const hasName = name !== undefined && name !== null;
  const hasPhone =
    phone !== undefined && phone !== null && String(phone).trim() !== "";
  if (!hasName && !hasPhone) {
    throw profileError("Tidak ada perubahan yang disimpan.", 400, "NOTHING_TO_UPDATE");
  }
  const newName = hasName ? validateName(name) : null;
  const newPhone = hasPhone ? normalizePhone(phone) : null;
  if (hasPhone && !newPhone) {
    throw profileError(
      "Nomor HP tidak valid (contoh: 812xxxx atau +62812xxxx).",
      400,
      "INVALID_PHONE",
    );
  }
  const { rows } = await query(
    "SELECT * FROM tinulung_users WHERE id = $1 LIMIT 1",
    [userId],
  );
  const current = rows[0];
  if (!current) {
    throw profileError("Akun tidak ditemukan. Masuk lagi.", 401, "UNAUTHORIZED");
  }
  const phoneChanged = Boolean(newPhone && current.phone !== newPhone);
  if (phoneChanged) {
    const code = String(otpCode ?? "").replace(/\D/g, "");
    if (code.length !== 6) {
      throw profileError(
        "Masukkan kode verifikasi 6 digit yang dikirim ke nomor HP baru.",
        400,
        "OTP_REQUIRED",
      );
    }
    // verifyOtp melempar INVALID_BODY / NO_ACTIVE_CODE / WRONG_CODE /
    // RATE_LIMITED dengan pesan yang sudah aman ditampilkan. Kode sekali
    // pakai — berhasil berarti nomor baru terbukti milik peminta.
    // (Bila UPDATE di bawah gagal karena balapan nomor — praktis tidak
    // mungkin — kode sudah terpakai dan peminta harus minta kode baru.)
    await verifyOtp(newPhone, code, "PHONE_CHANGE");
  }
  try {
    const updated = await withTransaction(async (client) => {
      if (phoneChanged) {
        // Cek ulang di dalam transaksi (balapan dengan perubahan lain).
        const taken = await client.query(
          "SELECT id FROM tinulung_users WHERE phone = $1 AND id <> $2 LIMIT 1",
          [newPhone, userId],
        );
        if (taken.rows.length > 0) {
          throw profileError("Nomor HP itu sudah dipakai akun lain.", 409, "PHONE_TAKEN");
        }
      }
      const { rows: out } = await client.query(
        `UPDATE tinulung_users
            SET name = COALESCE($1, name),
                phone = COALESCE($2, phone),
                phone_verified = CASE WHEN $3 THEN true ELSE phone_verified END,
                updated_at = now()
          WHERE id = $4
          RETURNING *`,
        [newName, newPhone, phoneChanged, userId],
      );
      return out[0];
    });
    return { user: publicUser(updated), phone_changed: phoneChanged };
  } catch (err) {
    if (err && err.code === "PHONE_TAKEN") throw err;
    if (err && err.code === "23505") {
      // Partial unique index phone: balapan dengan akun lain yang lebih
      // dulu memakai nomor yang sama.
      throw profileError("Nomor HP itu sudah dipakai akun lain.", 409, "PHONE_TAKEN");
    }
    throw err;
  }
}
