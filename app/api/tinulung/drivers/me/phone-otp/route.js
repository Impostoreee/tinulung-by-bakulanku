// POST /api/tinulung/drivers/me/phone-otp — langkah 1 ganti nomor HP
// driver: minta kode verifikasi ke nomor HP BARU (purpose
// 'PHONE_CHANGE', migrasi 015). Body: { phone } — nomor baru (08/+62).
// Body { target: "old" } meminta kode BUKTI ke nomor HP LAMA (audit
// 10; alternatifnya kata sandi akun saat PATCH).
// Hanya driver pemilik sesi. Kode 6 digit dikirim lewat WhatsApp,
// berlaku 5 menit, cooldown 60 detik, maks 5 percobaan. Respons tidak
// pernah berisi kode — hanya nomor termasker + expires_in.
// Bila migrasi 015 belum dijalankan, CHECK purpose menolak
// 'PHONE_CHANGE' (23514) -> 503 yang jujur, bukan 500 generik.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { getDriver } from "../../../../../lib/tinulung-auth.js";
import { requestDriverPhoneChangeOtp, requestDriverPhoneChangeOldOtp } from "../../../../../lib/tinulung-driver-profile.js";
import { clientIp } from "../../../../../lib/tinulung-auth-rate-limit.js";

const CODE_KEYS = {
  INVALID_PHONE: "srv.otp.invalid_phone",
  PHONE_UNCHANGED: "srv.profile.phone_unchanged",
  PHONE_TAKEN: "srv.profile.phone_taken",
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
    if (body.target === "old") {
      const r = await requestDriverPhoneChangeOldOtp(driver.id, {
        ip: clientIp(request),
      });
      return ok({ phone: r.masked_phone, target: "old", expires_in: r.expires_in });
    }
    const r = await requestDriverPhoneChangeOtp(driver.id, body.phone, {
      ip: clientIp(request),
    });
    return ok({ phone: r.masked_phone, target: "new", expires_in: r.expires_in });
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
        serverErr(lang, "srv.auth.phone_otp_unavailable"),
        503,
        "OTP_PURPOSE_NOT_AVAILABLE",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
