// /api/tinulung/drivers/me/email-verify — verifikasi email driver
// SUNGGUHAN (11 Des 2026, Andrea: buatkan). Ganti email selama ini
// hanya membuktikan pemilik akun menyetujui (OTP EMAIL_CHANGE ke nomor
// HP sekarang) — BUKAN bukti kepemilikan alamat email baru. Route ini
// menutup bagian keduanya: kode 6 digit dikirim ke alamat email BARU
// lewat Resend (migrasi 024, tabel tinulung_email_codes), dan hanya
// setelah kode benar email_verified menjadi true.
//
//   GET  — status { email, email_verified }.
//   POST { action: "request" } — minta kode ke email sekarang.
//   POST { action: "verify", code } — verifikasi kode.
// Respons TIDAK PERNAH berisi kode. Bila pengiriman email belum diatur
// (pengaturan smtp_settings kosong/bukan Resend), request menjawab 503
// EMAIL_NOT_CONFIGURED yang jujur — bukan "terkirim" palsu.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { getDriver } from "../../../../../lib/tinulung-auth.js";
import {
  getEmailVerificationStatus,
  requestEmailVerificationCode,
  verifyEmailCode,
} from "../../../../../lib/tinulung-email-verify.js";
import { clientIp } from "../../../../../lib/tinulung-auth-rate-limit.js";

const CODE_KEYS = {
  NO_EMAIL: "srv.email.no_email",
  ALREADY_VERIFIED: "srv.email.already_verified",
  RATE_LIMITED: "srv.email.too_many_requests",
  TOO_MANY_ATTEMPTS: "srv.email.too_many_attempts",
  COOLDOWN: "srv.email.cooldown",
  EMAIL_NOT_CONFIGURED: "srv.email.not_configured",
  EMAIL_SEND_FAILED: "srv.email.send_failed",
  INVALID_BODY: "srv.email.invalid_body",
  NO_ACTIVE_CODE: "srv.email.no_active_code",
  WRONG_CODE: "srv.email.wrong_code",
};

function mapError(err, lang) {
  if (err && err.status) {
    const key = CODE_KEYS[err.code];
    const res = fail(
      key
        ? serverErr(lang, key, { wait: err.retryAfter ?? 60 })
        : err.message,
      err.status,
      err.code ?? null,
    );
    if (err.retryAfter) res.headers.set("Retry-After", String(err.retryAfter));
    return res;
  }
  return null;
}

export async function GET(request) {
  const lang = await getServerLang();
  const driver = await getDriver(request);
  if (!driver) return fail(serverErr(lang, "srv.auth.unauthorized"), 401, "UNAUTHORIZED");
  try {
    const status = await getEmailVerificationStatus(driver.id);
    return ok(status);
  } catch (err) {
    return mapError(err, lang) ?? dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const driver = await getDriver(request);
  if (!driver) return fail(serverErr(lang, "srv.auth.unauthorized"), 401, "UNAUTHORIZED");
  const body = await readJson(request);
  const action = String(body.action ?? "").trim().toLowerCase();
  try {
    if (action === "request") {
      const r = await requestEmailVerificationCode(driver.id, { ip: clientIp(request) });
      return ok({
        email: r.email,
        expires_in: r.expires_in,
        message: serverErr(lang, "srv.email.code_sent"),
      });
    }
    if (action === "verify") {
      const r = await verifyEmailCode(driver.id, body.code);
      return ok({
        email: r.email,
        email_verified: true,
        message: serverErr(lang, "srv.email.verified"),
      });
    }
    return fail(serverErr(lang, "srv.email.invalid_body"), 400, "INVALID_BODY");
  } catch (err) {
    return mapError(err, lang) ?? dbErrorResponse(err, lang);
  }
}
