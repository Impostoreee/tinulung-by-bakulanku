// Kode verifikasi email driver (11 Des 2026, Andrea: verifikasi email
// sungguhan — bukti kepemilikan alamat email baru, bukan sekadar
// persetujuan pemilik akun).
//
// Alur: setelah email baru tersimpan lewat PATCH /drivers (OTP HP
// EMAIL_CHANGE — persetujuan pemilik), driver meminta kode ke alamat
// email BARU-nya -> kode 6 digit dikirim lewat Resend -> driver
// memasukkan kode -> bila benar, email_verified di tinulung_users
// menjadi true.
//
// Pola keamanan sama dengan OTP HP (app/lib/tinulung-otp.js): kode 6
// digit acak, disimpan sebagai HASH SHA-256 (plaintext TIDAK PERNAH
// disimpan), berlaku 15 menit, maks 5 percobaan per kode, cooldown
// kirim ulang 60 detik, maks 5x minta kode per jam per driver.
// Respons TIDAK PERNAH berisi kode. Kirim DULU, simpan hash SETELAH
// provider sukses — supaya tidak ada kode aktif yang tidak pernah
// terkirim ke pemilik alamat.
import crypto from "crypto";
import { query } from "./tinulung-db.js";
import { sendMail } from "./tinulung-mail.js";

export const EMAIL_CODE_TTL_SECONDS = 15 * 60; // 15 menit
export const EMAIL_CODE_RESEND_COOLDOWN_SECONDS = 60;
export const EMAIL_CODE_MAX_REQUESTS_PER_HOUR = 5;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
export const EMAIL_CODE_MAX_VERIFY_FAILURES_PER_HOUR = 10;

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

function hashEqual(a, b) {
  if (!a || !b) return false;
  const ba = Buffer.from(String(a), "hex");
  const bb = Buffer.from(String(b), "hex");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function emailError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

async function loadDriverWithUser(driverId) {
  const { rows } = await query(
    `SELECT d.*, u.email_verified AS user_email_verified, u.email AS user_email
       FROM tinulung_drivers d
       LEFT JOIN tinulung_users u ON u.id = d.user_id
      WHERE d.id = $1 LIMIT 1`,
    [driverId],
  );
  const driver = rows[0] ?? null;
  if (!driver) {
    throw emailError("Driver tidak ditemukan. Masuk lagi.", 404, "NOT_FOUND");
  }
  return driver;
}

// Status verifikasi email driver (untuk UI Edit Profil).
export async function getEmailVerificationStatus(driverId) {
  const driver = await loadDriverWithUser(driverId);
  return {
    email: driver.email || null,
    email_verified: Boolean(driver.user_email_verified) && driver.user_email === driver.email,
  };
}

// Minta kode verifikasi ke alamat email driver yang SEKARANG tersimpan.
// Mengembalikan { email, expires_in } — TIDAK PERNAH mengembalikan kode.
export async function requestEmailVerificationCode(driverId) {
  const driver = await loadDriverWithUser(driverId);
  const email = (driver.email || "").trim().toLowerCase();
  if (!email) {
    throw emailError("Akun ini belum punya alamat email.", 400, "NO_EMAIL");
  }
  if (driver.user_email_verified && driver.user_email === email) {
    throw emailError("Email ini sudah terverifikasi.", 400, "ALREADY_VERIFIED");
  }
  const recent = await query(
    `SELECT id, created_at FROM tinulung_email_codes
      WHERE driver_id = $1 AND created_at > now() - interval '1 hour'
      ORDER BY created_at DESC`,
    [driverId],
  );
  if (recent.rows.length >= EMAIL_CODE_MAX_REQUESTS_PER_HOUR) {
    throw emailError(
      "Terlalu banyak permintaan kode. Coba lagi 1 jam lagi.",
      429,
      "RATE_LIMITED",
    );
  }
  if (recent.rows.length > 0) {
    const wait =
      EMAIL_CODE_RESEND_COOLDOWN_SECONDS -
      Math.floor((Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000);
    if (wait > 0) {
      const err = emailError(
        `Tunggu ${wait} detik sebelum minta kode baru.`,
        429,
        "COOLDOWN",
      );
      err.retryAfter = wait;
      throw err;
    }
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  // Kirim DULU, simpan hash SETELAH pengiriman sukses.
  const sent = await sendMail({
    to: email,
    subject: "Kode verifikasi email Tinulung",
    text:
      `Kode verifikasi email Tinulung kamu: ${code}\n\n` +
      `Kode berlaku 15 menit. Jangan berikan kode ini ke siapa pun.\n` +
      `Bila kamu tidak meminta kode ini, abaikan email ini.`,
    html:
      `<p>Kode verifikasi email Tinulung kamu:</p>` +
      `<p style="font-size: 28px; font-weight: 800; letter-spacing: 4px;">${code}</p>` +
      `<p>Kode berlaku 15 menit. Jangan berikan kode ini ke siapa pun.</p>` +
      `<p>Bila kamu tidak meminta kode ini, abaikan email ini.</p>`,
  });
  if (!sent.ok) {
    if (sent.reason === "EMAIL_NOT_CONFIGURED") {
      throw emailError(
        "Pengiriman email belum diatur.",
        503,
        "EMAIL_NOT_CONFIGURED",
      );
    }
    throw emailError(
      sent.detail || "Gagal mengirim kode verifikasi. Coba lagi sebentar lagi.",
      502,
      "EMAIL_SEND_FAILED",
    );
  }
  await query(
    `INSERT INTO tinulung_email_codes (driver_id, email, code_hash, purpose, expires_at)
     VALUES ($1, $2, $3, 'EMAIL_VERIFY', now() + interval '${EMAIL_CODE_TTL_SECONDS} seconds')`,
    [driverId, email, sha256Hex(code)],
  );
  return { email, expires_in: EMAIL_CODE_TTL_SECONDS };
}

// Verifikasi kode yang dikirim ke email. Berhasil -> email_verified
// menjadi true di tinulung_users dan mengembalikan { email }.
export async function verifyEmailCode(driverId, rawCode) {
  const driver = await loadDriverWithUser(driverId);
  const email = (driver.email || "").trim().toLowerCase();
  const code = String(rawCode ?? "").replace(/\D/g, "");
  if (!email || code.length !== 6) {
    throw emailError("Kode 6 digit wajib diisi.", 400, "INVALID_BODY");
  }
  const failures = await query(
    `SELECT COALESCE(SUM(attempts), 0)::int AS total
       FROM tinulung_email_codes
      WHERE driver_id = $1 AND created_at > now() - interval '1 hour'`,
    [driverId],
  );
  if (Number(failures.rows[0]?.total ?? 0) >= EMAIL_CODE_MAX_VERIFY_FAILURES_PER_HOUR) {
    throw emailError(
      "Terlalu banyak percobaan salah. Minta kode baru 1 jam lagi.",
      429,
      "TOO_MANY_ATTEMPTS",
    );
  }
  const { rows } = await query(
    `SELECT * FROM tinulung_email_codes
      WHERE driver_id = $1 AND email = $2 AND verified_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`,
    [driverId, email],
  );
  const session = rows[0];
  if (!session) {
    throw emailError("Belum ada kode aktif. Minta kode baru.", 400, "NO_ACTIVE_CODE");
  }
  if (session.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
    await query("UPDATE tinulung_email_codes SET expires_at = now() WHERE id = $1", [
      session.id,
    ]);
    throw emailError("Terlalu banyak percobaan salah. Minta kode baru.", 429, "TOO_MANY_ATTEMPTS");
  }
  if (!hashEqual(session.code_hash, sha256Hex(code))) {
    await query(
      "UPDATE tinulung_email_codes SET attempts = attempts + 1 WHERE id = $1",
      [session.id],
    );
    throw emailError("Kode salah. Periksa lagi kode yang kamu terima.", 401, "WRONG_CODE");
  }
  await query(
    "UPDATE tinulung_email_codes SET verified_at = now() WHERE id = $1",
    [session.id],
  );
  if (driver.user_id) {
    await query(
      "UPDATE tinulung_users SET email_verified = true, updated_at = now() WHERE id = $1",
      [driver.user_id],
    );
  }
  return { email, email_verified: true };
}
