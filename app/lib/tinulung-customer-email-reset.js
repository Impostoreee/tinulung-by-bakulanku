// Reset kata sandi pelanggan via EMAIL (11 Des 2026).
// Jalur kedua selain OTP WhatsApp (app/lib/tinulung-password-reset.js):
// pelanggan CUSTOMER dengan email + password_hash meminta kode 6 digit
// ke emailnya, memverifikasi kode, lalu memakai route confirm yang
// sudah ada (POST /api/tinulung/auth/password-reset/confirm) dengan
// reset_token yang diterbitkan di sini — token yang sama persis seperti
// jalur WhatsApp, jadi confirm tidak perlu diubah.
// Pola disalin dari verifikasi email driver
// (app/lib/tinulung-email-verify.js): kode hash SHA-256, 15 menit,
// cooldown 60 detik, maks 5 permintaan/jam, maks 5 percobaan per kode.
// ANTI-ENUMERASI: email yang tidak terdaftar / bukan CUSTOMER / tanpa
// password_hash (akun Google saja) -> request mengembalikan { sent: false }
// dan route menjawab pesan generik yang sama seperti bila terkirim.
// Pengiriman memakai sendMail/getSmtpSettings dari
// app/lib/tinulung-mail.js (Resend) — lib itu TIDAK diubah di sini.
// Bila SMTP belum lengkap -> EMAIL_NOT_CONFIGURED (jangan pura-pura
// terkirim), sama seperti verifikasi email driver.
// ATOMIK (inspeksi #34, pola tinulung-otp.js): kuota/cooldown +
// reservasi baris dalam transaksi berkunci advisory per akun sebelum
// email dikirim; reservasi lahir kedaluwarsa, diaktifkan setelah
// pengiriman sukses, dan tetap memakan kuota/cooldown bila gagal.
// Verifikasi + penerbitan reset_token satu transaksi yang sama.
import crypto from "node:crypto";
import { query, withTransaction } from "./tinulung-db.js";
import { sendMail } from "./tinulung-mail.js";
import { RESET_TOKEN_TTL_SECONDS } from "./tinulung-password-reset.js";
import {
  checkEmailCodeSendRateLimit,
  recordEmailCodeSendAttempt,
} from "./tinulung-auth-rate-limit.js";

export const CUSTOMER_EMAIL_CODE_TTL_SECONDS = 15 * 60; // 15 menit
export const CUSTOMER_EMAIL_CODE_RESEND_COOLDOWN_SECONDS = 60;
export const CUSTOMER_EMAIL_CODE_MAX_REQUESTS_PER_HOUR = 5;
export const CUSTOMER_EMAIL_CODE_MAX_ATTEMPTS = 5;
export const CUSTOMER_EMAIL_CODE_MAX_VERIFY_FAILURES_PER_HOUR = 10;

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

function hashEqual(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function emailResetError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function normalizeEmail(raw) {
  const mail = String(raw ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail : null;
}

// Akun pelanggan yang bisa reset via email: peran CUSTOMER, email
// terisi, dan punya password_hash (akun yang masuknya hanya Google
// tidak punya kata sandi untuk di-reset).
async function findResettableCustomer(email) {
  const { rows } = await query(
    `SELECT id, email, password_hash FROM tinulung_users
      WHERE lower(email) = $1 AND role = 'CUSTOMER' LIMIT 1`,
    [email],
  );
  const user = rows[0];
  if (!user || !user.password_hash) return null;
  return user;
}

// Langkah 1 — minta kode reset ke email. Mengembalikan { sent } hanya
// untuk log internal server; pemanggil menjawab generik.
export async function requestCustomerEmailResetCode(rawEmail, { ip = null } = {}) {
  const email = normalizeEmail(rawEmail);
  if (!email) return { sent: false };
  const user = await findResettableCustomer(email);
  if (!user) return { sent: false };
  // Batas IP kirim kode email (audit 9): satu IP memutar banyak
  // email tidak bisa membanjiri kotak masuk orang lain. Kena batas
  // = sent:false, route tetap menjawab generik (anti-enumerasi).
  if (await checkEmailCodeSendRateLimit({ ip })) return { sent: false };
  await recordEmailCodeSendAttempt({ ip });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  // Reservasi atomik (kunci advisory per akun): cek 5/jam + cooldown
  // 60 detik + INSERT reservasi kedaluwarsa dalam satu transaksi.
  const reserved = await withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `tinulung-customer-email-code:${user.id}`,
    ]);
    const recent = await client.query(
      `SELECT id, created_at FROM tinulung_customer_email_codes
        WHERE user_id = $1 AND created_at > now() - interval '1 hour'
        ORDER BY created_at DESC`,
      [user.id],
    );
    if (recent.rows.length >= CUSTOMER_EMAIL_CODE_MAX_REQUESTS_PER_HOUR) {
      return { limited: true };
    }
    if (recent.rows.length > 0) {
      const wait =
        CUSTOMER_EMAIL_CODE_RESEND_COOLDOWN_SECONDS -
        Math.floor((Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000);
      if (wait > 0) return { limited: true };
    }
    const { rows } = await client.query(
      `INSERT INTO tinulung_customer_email_codes (user_id, email, code_hash, purpose, expires_at)
       VALUES ($1, $2, $3, 'PASSWORD_RESET', now()) RETURNING id`,
      [user.id, email, sha256Hex(code)],
    );
    return { id: rows[0].id };
  });
  if (reserved.limited) return { sent: false };
  const sent = await sendMail({
    to: email,
    subject: "Kode reset kata sandi Tinulung",
    text:
      `Kode reset kata sandi Tinulung kamu: ${code}\n\n` +
      `Kode berlaku 15 menit. Jangan berikan kode ini ke siapa pun.\n` +
      `Bila kamu tidak meminta kode ini, abaikan email ini.`,
    html:
      `<p>Kode reset kata sandi Tinulung kamu:</p>` +
      `<p style="font-size: 28px; font-weight: 800; letter-spacing: 4px;">${code}</p>` +
      `<p>Kode berlaku 15 menit. Jangan berikan kode ini ke siapa pun.</p>` +
      `<p>Bila kamu tidak meminta kode ini, abaikan email ini.</p>`,
  });
  if (!sent.ok) {
    // Reservasi tetap kedaluwarsa: kuota + cooldown tetap berlaku.
    if (sent.reason === "EMAIL_NOT_CONFIGURED") {
      throw emailResetError("Pengiriman email belum diatur.", 503, "EMAIL_NOT_CONFIGURED");
    }
    throw emailResetError(
      sent.detail || "Gagal mengirim kode reset. Coba lagi sebentar lagi.",
      502,
      "EMAIL_SEND_FAILED",
    );
  }
  await query(
    `UPDATE tinulung_customer_email_codes
        SET expires_at = now() + interval '${CUSTOMER_EMAIL_CODE_TTL_SECONDS} seconds'
      WHERE id = $1 AND verified_at IS NULL`,
    [reserved.id],
  );
  return { sent: true, expires_in: CUSTOMER_EMAIL_CODE_TTL_SECONDS };
}

// Langkah 2 — verifikasi kode email, terbitkan reset_token sekali pakai
// (format + tabel yang sama seperti jalur OTP WhatsApp). Atomik:
// batas gagal/jam, attempts, tanda sekali pakai, dan insert token
// dalam satu transaksi berkunci advisory (inspeksi #34).
export async function verifyCustomerEmailResetCode(rawEmail, rawCode) {
  const email = normalizeEmail(rawEmail);
  const code = String(rawCode ?? "").replace(/\D/g, "");
  if (!email || code.length !== 6) {
    throw emailResetError("Kode 6 digit wajib diisi.", 400, "INVALID_BODY");
  }
  const user = await findResettableCustomer(email);
  if (!user) {
    throw emailResetError("Belum ada kode aktif. Minta kode baru.", 400, "NO_ACTIVE_CODE");
  }
  const result = await withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `tinulung-customer-email-code:${user.id}`,
    ]);
    const failures = await client.query(
      `SELECT COALESCE(SUM(attempts), 0)::int AS total
         FROM tinulung_customer_email_codes
        WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
      [user.id],
    );
    if (Number(failures.rows[0]?.total ?? 0) >= CUSTOMER_EMAIL_CODE_MAX_VERIFY_FAILURES_PER_HOUR) {
      return { error: emailResetError("Terlalu banyak percobaan salah. Minta kode baru 1 jam lagi.", 429, "TOO_MANY_ATTEMPTS") };
    }
    const { rows } = await client.query(
      `SELECT * FROM tinulung_customer_email_codes
        WHERE user_id = $1 AND email = $2 AND verified_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [user.id, email],
    );
    const session = rows[0];
    if (!session) {
      return { error: emailResetError("Belum ada kode aktif. Minta kode baru.", 400, "NO_ACTIVE_CODE") };
    }
    if (session.attempts >= CUSTOMER_EMAIL_CODE_MAX_ATTEMPTS) {
      await client.query("UPDATE tinulung_customer_email_codes SET expires_at = now() WHERE id = $1", [session.id]);
      return { error: emailResetError("Terlalu banyak percobaan salah. Minta kode baru.", 429, "TOO_MANY_ATTEMPTS") };
    }
    if (!hashEqual(session.code_hash, sha256Hex(code))) {
      await client.query(
        "UPDATE tinulung_customer_email_codes SET attempts = attempts + 1 WHERE id = $1",
        [session.id],
      );
      return { error: emailResetError("Kode salah. Periksa lagi kode yang kamu terima.", 401, "WRONG_CODE") };
    }
    const used = await client.query(
      `UPDATE tinulung_customer_email_codes SET verified_at = now()
        WHERE id = $1 AND verified_at IS NULL AND expires_at > now()
        RETURNING id`,
      [session.id],
    );
    if (used.rows.length === 0) {
      return { error: emailResetError("Belum ada kode aktif. Minta kode baru.", 400, "NO_ACTIVE_CODE") };
    }
    const resetToken = crypto.randomBytes(32).toString("base64url");
    await client.query(
      `INSERT INTO tinulung_password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + interval '${RESET_TOKEN_TTL_SECONDS} seconds')`,
      [user.id, sha256Hex(resetToken)],
    );
    return { resetToken, expires_in: RESET_TOKEN_TTL_SECONDS };
  });
  if (result.error) throw result.error;
  return result;
}
