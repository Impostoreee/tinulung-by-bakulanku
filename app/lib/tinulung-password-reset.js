// Alur reset kata sandi Tinulung (migrasi 007).
//
//   1. requestPasswordReset(identifier) — identifier = email ATAU nomor HP.
//      Akun dicari dari email (lower) atau phone (E.164). Bila akun ada DAN
//      punya nomor HP terdaftar, OTP 6 digit purpose 'PASSWORD_RESET'
//      dikirim lewat WhatsApp (provider yang sama dengan OTP login —
//      tinulung-otp.js + tinulung-otp-provider.js, template bakulan_otp).
//      Bila akun tidak ada / tidak punya nomor HP / rate limit / kirim
//      gagal: TIDAK ada OTP, tapi pemanggil tetap menjawab generik —
//      respons request SAMA untuk semua kasus (anti-enumerasi akun).
//   2. verifyResetOtp(identifier, code) — verifikasi OTP purpose
//      'PASSWORD_RESET' (hash, 5 menit, maks 5 percobaan, cooldown,
//      sekali pakai — aturan yang sama dengan OTP login). Berhasil ->
//      terbitkan token reset acak 32 byte; yang disimpan hanya HASH
//      SHA-256-nya di tinulung_password_reset_tokens (15 menit, sekali
//      pakai). Token mentah dikembalikan SEKALI ke pemanggil.
//   3. confirmPasswordReset(resetToken, password, passwordConfirm) —
//      validasi kata sandi baru di server (min 8, maks 128, cocok dengan
//      konfirmasi, tidak sama dengan kata sandi lama), ganti password_hash
//      (scrypt, sama seperti daftar), tandai token terpakai, lalu CABUT
//      SEMUA sesi aktif akun itu (login ulang di semua perangkat).
//
// Keamanan: OTP dan token reset tidak pernah muncul di log; token yang
// sudah dipakai / kedaluwarsa / tidak dikenal ditolak dengan pesan yang
// sama (INVALID_TOKEN) supaya tidak bisa ditebak.
import crypto from "crypto";
import { query, withTransaction } from "./tinulung-db.js";
import { normalizePhone } from "./tinulung-helpers.js";
import { hashPassword, verifyPassword } from "./tinulung-auth.js";
import { requestOtp, verifyOtp, OTP_TTL_SECONDS } from "./tinulung-otp.js";

export const RESET_TOKEN_TTL_SECONDS = 15 * 60; // 15 menit
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

// Pesan generik untuk langkah request — dipakai untuk akun ada, tidak ada,
// tanpa nomor HP, rate limit, maupun kirim gagal. JANGAN dibedakan.
export const REQUEST_GENERIC_MESSAGE =
  "Bila akun dengan email/nomor HP itu ada dan punya nomor HP terdaftar, kode reset dikirim lewat WhatsApp. Berlaku 5 menit.";

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

function resetError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

// Cari akun dari identifier: email (mengandung '@') atau nomor HP.
// Mengembalikan baris tinulung_users atau null. TIDAK PERNAH melempar
// untuk identifier yang tidak cocok — pemanggil yang memutuskan respons.
export async function findUserByIdentifier(identifier) {
  const raw = String(identifier ?? "").trim();
  if (!raw) return null;
  if (raw.includes("@")) {
    const mail = raw.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return null;
    const { rows } = await query(
      "SELECT * FROM tinulung_users WHERE lower(email) = $1 LIMIT 1",
      [mail],
    );
    return rows[0] ?? null;
  }
  const phone = normalizePhone(raw);
  if (!phone) return null;
  const { rows } = await query(
    "SELECT * FROM tinulung_users WHERE phone = $1 LIMIT 1",
    [phone],
  );
  return rows[0] ?? null;
}

// Langkah 1 — minta kode reset. Selalu "berhasil" dari sisi pemanggil:
// { sent: boolean } hanya untuk log internal server (bukan respons API).
// Rate limit / cooldown / gagal kirim -> sent: false, tanpa OTP baru.
export async function requestPasswordReset(identifier, { ip = null } = {}) {
  const user = await findUserByIdentifier(identifier);
  if (!user || !user.phone) return { sent: false };
  try {
    // Batas IP kirim OTP (audit 9) ikut ditegakkan di requestOtp;
    // kena batas = sent:false dan pemanggil tetap menjawab generik
    // yang sama (anti-enumerasi tidak berubah).
    await requestOtp(user.phone, "PASSWORD_RESET", { ip });
    return { sent: true, expires_in: OTP_TTL_SECONDS };
  } catch {
    // Rate limit, cooldown, provider belum diatur / gagal kirim:
    // jangan bocorkan lewat respons — pemanggil menjawab generik.
    return { sent: false };
  }
}

// Langkah 2 — verifikasi OTP reset, terbitkan token reset sekali pakai.
// Mengembalikan { resetToken, expires_in }. Token mentah hanya ada di
// sini (dan sekali di respons ke pemilik nomor yang lolos OTP).
export async function verifyResetOtp(identifier, code) {
  const user = await findUserByIdentifier(identifier);
  if (!user || !user.phone) {
    throw resetError("Belum ada kode aktif. Minta kode baru.", 400, "NO_ACTIVE_CODE");
  }
  // verifyOtp melempar INVALID_BODY / NO_ACTIVE_CODE / WRONG_CODE /
  // RATE_LIMITED dengan pesan yang sudah aman ditampilkan.
  await verifyOtp(user.phone, code, "PASSWORD_RESET");
  const resetToken = crypto.randomBytes(32).toString("base64url");
  await query(
    `INSERT INTO tinulung_password_reset_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '${RESET_TOKEN_TTL_SECONDS} seconds')`,
    [user.id, sha256Hex(resetToken)],
  );
  return { resetToken, expires_in: RESET_TOKEN_TTL_SECONDS };
}

// Validasi kata sandi baru (server — bukan hanya klien).
function validateNewPassword(password, passwordConfirm, oldHash) {
  const pw = String(password ?? "");
  const confirm = String(passwordConfirm ?? "");
  if (pw.length < MIN_PASSWORD_LENGTH) {
    throw resetError(
      `Kata sandi baru minimal ${MIN_PASSWORD_LENGTH} karakter.`,
      400,
      "PASSWORD_TOO_SHORT",
    );
  }
  if (pw.length > MAX_PASSWORD_LENGTH) {
    throw resetError("Kata sandi baru terlalu panjang (maks 128 karakter).", 400, "PASSWORD_TOO_LONG");
  }
  if (pw !== confirm) {
    throw resetError("Konfirmasi kata sandi tidak cocok.", 400, "PASSWORD_MISMATCH");
  }
  if (oldHash && verifyPassword(pw, oldHash)) {
    throw resetError(
      "Kata sandi baru tidak boleh sama dengan kata sandi lama.",
      400,
      "PASSWORD_SAME_AS_OLD",
    );
  }
}

// Langkah 3 — ganti kata sandi dengan token reset. Token dipakai sekali
// secara ATOMIK (inspeksi #34): UPDATE bersyarat used_at IS NULL +
// belum kedaluwarsa dalam transaksi yang sama dengan ganti kata sandi
// + cabut sesi — dua confirm bersamaan, hanya satu yang menang;
// yang kalah ditolak INVALID_TOKEN tanpa mengubah apa pun.
export async function confirmPasswordReset(resetToken, password, passwordConfirm) {
  const token = String(resetToken ?? "").trim();
  if (!token) {
    throw resetError("Token reset tidak valid atau sudah kedaluwarsa.", 400, "INVALID_TOKEN");
  }
  const { rows } = await query(
    `SELECT t.*, u.password_hash
       FROM tinulung_password_reset_tokens t
       JOIN tinulung_users u ON u.id = t.user_id
      WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now()
      LIMIT 1`,
    [sha256Hex(token)],
  );
  const row = rows[0];
  if (!row) {
    throw resetError("Token reset tidak valid atau sudah kedaluwarsa.", 400, "INVALID_TOKEN");
  }
  // Validasi SEBELUM token dihabiskan: kata sandi tidak sah tidak
  // membakar token (pengguna bisa perbaiki lalu kirim ulang).
  validateNewPassword(password, passwordConfirm, row.password_hash);
  const result = await withTransaction(async (client) => {
    const used = await client.query(
      `UPDATE tinulung_password_reset_tokens SET used_at = now()
        WHERE id = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [row.id],
    );
    if (used.rows.length === 0) return { error: true };
    await client.query(
      "UPDATE tinulung_users SET password_hash = $1, updated_at = now() WHERE id = $2",
      [hashPassword(password), row.user_id],
    );
    // Cabut SEMUA sesi aktif akun ini — paksa login ulang di semua perangkat.
    await client.query(
      "UPDATE tinulung_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [row.user_id],
    );
    return { userId: row.user_id };
  });
  if (result.error) {
    throw resetError("Token reset tidak valid atau sudah kedaluwarsa.", 400, "INVALID_TOKEN");
  }
  return { userId: result.userId };
}
