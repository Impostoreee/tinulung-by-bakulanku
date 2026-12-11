// Logika OTP login nomor HP Tinulung (pola Kawai0511 bagian D).
//
// Aturan (persis pola Kawai, disesuaikan ke 5 menit seperti Kawai):
//   - Nomor dinormalisasi E.164 (+62) — pakai normalizePhone() yang sama
//     dengan pendaftaran driver.
//   - OTP 6 digit acak (crypto.randomInt), disimpan sebagai HASH SHA-256
//     di tinulung_otp_codes.code_hash — plaintext TIDAK PERNAH disimpan.
//   - Kedaluwarsa 5 menit; maks 5 percobaan per kode (percobaan ke-6
//     menutup kode itu); cooldown kirim ulang 60 detik.
//   - Rate limit: maks 5x minta kode per jam per nomor; maks 10x
//     verifikasi gagal per jam per nomor (dihitung dari SUM(attempts)).
//   - Respons TIDAK PERNAH berisi kode OTP (hanya expires_in / retry_after).
//   - Kode yang berhasil diverifikasi ditandai verified_at — satu kode
//     hanya bisa dipakai sekali (replay ditolak).
//   - Pengiriman lewat provider interface (tinulung-otp-provider.js).
//     Bila provider gagal (mis. template belum APPROVED), kode TIDAK
//     disimpan — peminta diminta coba lagi nanti (502 OTP_SEND_FAILED).
//     Jangan pernah mengirim kode lewat jalur lain (tanpa SMS baru).
import crypto from "crypto";
import { query } from "./tinulung-db.js";
import { normalizePhone } from "./tinulung-helpers.js";
import { sendOtp } from "./tinulung-otp-provider.js";

export const OTP_TTL_SECONDS = 5 * 60; // 5 menit
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_REQUESTS_PER_HOUR = 5;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_VERIFY_FAILURES_PER_HOUR = 10;
export const OTP_PURPOSES = ["LOGIN", "PASSWORD_RESET", "PHONE_CHANGE", "EMAIL_CHANGE", "REGISTRATION"];

// Purpose membedakan kode login, kode reset kata sandi (migrasi 007),
// kode verifikasi nomor HP baru saat ubah profil (migrasi 015), dan kode
// verifikasi ganti email driver (migrasi 021 — kode dikirim ke nomor HP
// driver yang sekarang), dan kode verifikasi kepemilikan nomor HP saat
// pendaftaran driver (migrasi 023 — REGISTRATION, wajib sebelum akun +
// kata sandi dibuat): kode satu purpose tidak bisa dipakai untuk
// purpose lain. Rate limit / cooldown dihitung PER PURPOSE supaya
// permintaan reset tidak memakan kuota login (dan sebaliknya).

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

function hashEqual(a, b) {
  if (!a || !b) return false;
  const ba = Buffer.from(String(a), "hex");
  const bb = Buffer.from(String(b), "hex");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function otpError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

// Minta kode OTP baru untuk nomor HP. Mengembalikan { phone, expires_in }
// — TIDAK PERNAH mengembalikan kode.
// purpose: 'LOGIN' (default), 'PASSWORD_RESET' (migrasi 007),
// 'PHONE_CHANGE' (migrasi 015 — verifikasi nomor HP baru saat ubah
// profil), 'EMAIL_CHANGE' (migrasi 021 — verifikasi ganti email
// driver, kode dikirim ke nomor HP sekarang), atau 'REGISTRATION'
// (migrasi 023 — verifikasi kepemilikan nomor HP saat pendaftaran
// driver; wajib sebelum akun + kata sandi dibuat).
export async function requestOtp(rawPhone, purpose = "LOGIN") {
  if (!OTP_PURPOSES.includes(purpose)) {
    throw otpError("Purpose OTP tidak dikenal.", 400, "INVALID_PURPOSE");
  }
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    throw otpError(
      "Nomor HP tidak valid (contoh: 812xxxx atau +62812xxxx).",
      400,
      "INVALID_PHONE",
    );
  }
  // Rate limit: maks 5 kode/jam per nomor per purpose.
  const recent = await query(
    `SELECT id, created_at FROM tinulung_otp_codes
      WHERE phone = $1 AND purpose = $2 AND created_at > now() - interval '1 hour'
      ORDER BY created_at DESC`,
    [phone, purpose],
  );
  if (recent.rows.length >= OTP_MAX_REQUESTS_PER_HOUR) {
    throw otpError(
      "Terlalu banyak permintaan kode. Coba lagi 1 jam lagi.",
      429,
      "RATE_LIMITED",
    );
  }
  // Cooldown 60 detik sejak kode terakhir.
  if (recent.rows.length > 0) {
    const wait =
      OTP_RESEND_COOLDOWN_SECONDS -
      Math.floor((Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000);
    if (wait > 0) {
      const err = otpError(
        `Tunggu ${wait} detik sebelum minta kode baru.`,
        429,
        "COOLDOWN",
      );
      err.retryAfter = wait;
      throw err;
    }
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  // Kirim DULU, simpan hash SETELAH provider sukses — supaya tidak ada
  // kode aktif yang tidak pernah terkirim ke pemilik nomor.
  let sent;
  try {
    sent = await sendOtp({ phone, code });
  } catch (err) {
    if (err.code === "NOT_CONFIGURED") {
      throw otpError(err.message, 503, "OTP_NOT_CONFIGURED");
    }
    throw otpError(
      err.message || "Gagal mengirim kode OTP. Coba lagi sebentar lagi.",
      502,
      "OTP_SEND_FAILED",
    );
  }
  await query(
    `INSERT INTO tinulung_otp_codes (phone, code_hash, purpose, expires_at)
     VALUES ($1, $2, $3, now() + interval '${OTP_TTL_SECONDS} seconds')`,
    [phone, sha256Hex(code), purpose],
  );
  return { phone, channel: sent?.channel ?? "whatsapp", expires_in: OTP_TTL_SECONDS };
}

// Verifikasi kode OTP. Berhasil -> kode ditandai verified_at (sekali pakai)
// dan mengembalikan { phone }. Gagal -> attempts +1; kode ditutup bila
// attempts mencapai maks atau sudah kedaluwarsa.
// purpose harus sama dengan saat kode diminta ('LOGIN' /
// 'PASSWORD_RESET' / 'PHONE_CHANGE' / 'EMAIL_CHANGE' / 'REGISTRATION').

// Apakah nomor ini punya kode purpose yang SUDAH terverifikasi dalam
// window menit terakhir? Dipakai pendaftaran driver: POST /drivers
// menolak bila tidak ada kode REGISTRATION terverifikasi untuk nomor
// itu (11 Des 2026 — tutup celah daftar pakai nomor orang lain).
// Kode yang sudah terverifikasi tetap "berlaku" selama window, supaya
// langkah verifikasi (verify) dan langkah pembuatan akun (POST) bisa
// berupa dua panggilan terpisah.
export async function hasRecentVerifiedOtp(rawPhone, purpose, windowMinutes = 10) {
  if (!OTP_PURPOSES.includes(purpose)) return false;
  const phone = normalizePhone(rawPhone);
  if (!phone) return false;
  const { rows } = await query(
    `SELECT 1 FROM tinulung_otp_codes
      WHERE phone = $1 AND purpose = $2
        AND verified_at IS NOT NULL
        AND verified_at > now() - ($3 || ' minutes')::interval
      LIMIT 1`,
    [phone, purpose, String(windowMinutes)],
  );
  return rows.length > 0;
}

// Habiskan kode purpose yang sudah terverifikasi untuk nomor ini
// (dipakai setelah pendaftaran berhasil — kode tidak bisa dipakai
// untuk pendaftaran kedua dengan nomor yang sama).
export async function consumeVerifiedOtp(rawPhone, purpose) {
  if (!OTP_PURPOSES.includes(purpose)) return;
  const phone = normalizePhone(rawPhone);
  if (!phone) return;
  await query(
    `UPDATE tinulung_otp_codes SET expires_at = now()
      WHERE phone = $1 AND purpose = $2 AND verified_at IS NOT NULL`,
    [phone, purpose],
  );
}
export async function verifyOtp(rawPhone, rawCode, purpose = "LOGIN") {
  if (!OTP_PURPOSES.includes(purpose)) {
    throw otpError("Purpose OTP tidak dikenal.", 400, "INVALID_PURPOSE");
  }
  const phone = normalizePhone(rawPhone);
  const code = String(rawCode ?? "").replace(/\D/g, "");
  if (!phone || code.length !== 6) {
    throw otpError("Nomor HP dan kode 6 digit wajib diisi.", 400, "INVALID_BODY");
  }
  // Rate limit verifikasi: maks 10 percobaan gagal/jam per nomor per purpose.
  const failures = await query(
    `SELECT COALESCE(SUM(attempts), 0)::int AS total
       FROM tinulung_otp_codes
      WHERE phone = $1 AND purpose = $2 AND created_at > now() - interval '1 hour'`,
    [phone, purpose],
  );
  if (Number(failures.rows[0]?.total ?? 0) >= OTP_MAX_VERIFY_FAILURES_PER_HOUR) {
    throw otpError(
      "Terlalu banyak percobaan salah. Minta kode baru 1 jam lagi.",
      429,
      "RATE_LIMITED",
    );
  }
  const { rows } = await query(
    `SELECT * FROM tinulung_otp_codes
      WHERE phone = $1 AND purpose = $2 AND verified_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`,
    [phone, purpose],
  );
  const session = rows[0];
  if (!session) {
    throw otpError("Belum ada kode aktif. Minta kode baru.", 400, "NO_ACTIVE_CODE");
  }
  if (session.attempts >= OTP_MAX_ATTEMPTS) {
    await query("UPDATE tinulung_otp_codes SET expires_at = now() WHERE id = $1", [
      session.id,
    ]);
    throw otpError("Terlalu banyak percobaan salah. Minta kode baru.", 429, "RATE_LIMITED");
  }
  if (!hashEqual(session.code_hash, sha256Hex(code))) {
    await query(
      "UPDATE tinulung_otp_codes SET attempts = attempts + 1 WHERE id = $1",
      [session.id],
    );
    throw otpError("Kode salah. Periksa lagi kode yang kamu terima.", 401, "WRONG_CODE");
  }
  await query(
    "UPDATE tinulung_otp_codes SET verified_at = now() WHERE id = $1",
    [session.id],
  );
  return { phone };
}
