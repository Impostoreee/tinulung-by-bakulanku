// POST /api/tinulung/drivers/me/email-otp — langkah 1 ganti email
// driver: minta kode verifikasi (purpose 'EMAIL_CHANGE', migrasi 021).
// Body: { email } — alamat email baru. Kode 6 digit dikirim lewat
// WhatsApp ke nomor HP driver yang SEKARANG (membuktikan pemilik akun
// menyetujui pergantian — BUKAN bukti kepemilikan alamat email baru,
// karena aplikasi belum punya pengiriman email). Berlaku 5 menit,
// cooldown 60 detik, maks 5 percobaan. Respons tidak pernah berisi
// kode — hanya email baru + nomor termasker + expires_in.
// Bila migrasi 021 belum dijalankan, CHECK purpose menolak
// 'EMAIL_CHANGE' (23514) -> 503 yang jujur, bukan 500 generik.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { getDriver } from "../../../../../lib/tinulung-auth.js";
import { requestDriverEmailChangeOtp } from "../../../../../lib/tinulung-driver-profile.js";
import { clientIp } from "../../../../../lib/tinulung-auth-rate-limit.js";

const CODE_KEYS = {
  INVALID_EMAIL: "srv.driver.email_invalid",
  EMAIL_UNCHANGED: "srv.driver.email_unchanged",
  EMAIL_TAKEN: "srv.driver.email_taken",
  NO_PHONE: "srv.driver.no_phone",
  RATE_LIMITED: "srv.otp.too_many_requests",
  COOLDOWN: "srv.otp.cooldown",
  OTP_SEND_FAILED: "srv.otp.send_failed",
  OTP_NOT_CONFIGURED: "srv.otp.not_configured",
};

export async function POST(request) {
  const lang = await getServerLang();
  const driver = await getDriver(request);
  if (!driver) return fail(serverErr(lang, "srv.auth.unauthorized"), 401, "UNAUTHORIZED");
  const body = await readJson(request);
  try {
    const r = await requestDriverEmailChangeOtp(driver.id, body.email, {
      ip: clientIp(request),
    });
    return ok({ email: r.email, phone: r.masked_phone, expires_in: r.expires_in });
  } catch (err) {
    if (err && err.status) {
      const key = CODE_KEYS[err.code];
      return fail(
        key
          ? serverErr(lang, key, { wait: err.retryAfter ?? 60 })
          : err.message,
        err.status,
        err.code ?? null,
      );
    }
    if (err && err.code === "23514") {
      return fail(
        serverErr(lang, "srv.driver.email_otp_unavailable"),
        503,
        "OTP_PURPOSE_NOT_AVAILABLE",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
