// POST /api/tinulung/auth/otp/registration/request — langkah 1 verifikasi
// nomor HP saat pendaftaran driver (11 Des 2026, Andrea: verifikasi OTP
// saat pendaftaran — tutup celah daftar pakai nomor HP orang lain).
// Body: { phone }. Kode 6 digit (purpose 'REGISTRATION', migrasi 023)
// dikirim lewat WhatsApp ke nomor itu. Respons TIDAK PERNAH berisi kode.
// Bila migrasi 023 belum dijalankan, CHECK purpose menolak
// 'REGISTRATION' (23514) -> 503 yang jujur, bukan 500 generik.
import { ok, fail, readJson, maskPhone, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requestOtp } from "../../../../../../lib/tinulung-otp.js";
import {
  clientIp,
  checkOtpSendRateLimit,
  recordOtpSendAttempt,
} from "../../../../../../lib/tinulung-auth-rate-limit.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  try {
    // Batas IP kirim OTP (pola rate-limit login, scope 'otp-send'):
    // batas per nomor saja tidak menghentikan satu IP memutar
    // banyak nomor. Kunci diperiksa sebelum kode dibuat; setiap
    // percobaan dicatat (termasuk nomor tidak sah/gagal provider)
    // supaya endpoint tidak bisa dipanggil tanpa batas.
    const ip = clientIp(request);
    const limited = await checkOtpSendRateLimit({ ip, lang });
    if (limited) return limited.error;
    await recordOtpSendAttempt({ ip });
    const result = await requestOtp(body.phone, "REGISTRATION");
    return ok({
      phone: maskPhone(result.phone),
      channel: result.channel,
      expires_in: result.expires_in,
      message: serverErr(lang, "srv.otp.sent_whatsapp"),
    });
  } catch (err) {
    if (err.code === "INVALID_PHONE")
      return fail(serverErr(lang, "srv.otp.invalid_phone"), 400, err.code);
    if (err.code === "INVALID_PURPOSE")
      return fail(serverErr(lang, "srv.otp.invalid_purpose"), 400, err.code);
    if (err.code === "RATE_LIMITED" || err.code === "COOLDOWN") {
      const res = fail(
        serverErr(
          lang,
          err.code === "COOLDOWN" ? "srv.otp.cooldown" : "srv.otp.too_many_requests",
          { wait: err.retryAfter ?? 60 },
        ),
        429,
        err.code,
      );
      if (err.retryAfter) res.headers.set("Retry-After", String(err.retryAfter));
      return res;
    }
    if (err.code === "OTP_NOT_CONFIGURED")
      return fail(serverErr(lang, "srv.otp.not_configured"), 503, err.code);
    if (err.code === "OTP_SEND_FAILED")
      return fail(serverErr(lang, "srv.otp.send_failed"), 502, err.code);
    if (err && err.code === "23514") {
      return fail(
        serverErr(lang, "srv.driver.registration_otp_unavailable"),
        503,
        "OTP_PURPOSE_NOT_AVAILABLE",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
