// POST /api/tinulung/drivers/me/password-otp — minta kode verifikasi
// untuk buat/ganti kata sandi driver (purpose 'PASSWORD_RESET').
// Kode 6 digit dikirim lewat WhatsApp ke nomor HP driver yang
// sekarang. Berlaku 5 menit, cooldown 60 detik, maks 5 percobaan.
// Respons tidak pernah berisi kode — hanya nomor termasker + expires_in.
import {
  ok,
  fail,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { getDriver } from "../../../../../lib/tinulung-auth.js";
import { requestDriverPasswordOtp } from "../../../../../lib/tinulung-driver-profile.js";
import { clientIp } from "../../../../../lib/tinulung-auth-rate-limit.js";

const CODE_KEYS = {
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
  try {
    const r = await requestDriverPasswordOtp(driver.id, { ip: clientIp(request) });
    return ok({ phone: r.masked_phone, expires_in: r.expires_in });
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
    return dbErrorResponse(err, lang);
  }
}
