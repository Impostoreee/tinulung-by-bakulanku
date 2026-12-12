// POST /api/tinulung/auth/otp/request — minta kode OTP login nomor HP.
// Body: { phone }. Respons: { phone (E.164, termasker di klien), channel,
// expires_in } — TIDAK PERNAH berisi kode OTP.
// Aturan: cooldown 60 dtk, maks 5x/jam per nomor + 30x/jam per IP
// (audit 9, ember 'otp-send' bersama semua purpose), kode 6 digit
// hash + 5 menit
// (lihat app/lib/tinulung-otp.js). Provider WhatsApp Bakulanku;
// bila belum terkonfigurasi -> 503 OTP_NOT_CONFIGURED, bila kirim
// gagal -> 502 OTP_SEND_FAILED.
import { ok, fail, readJson, maskPhone, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requestOtp } from "../../../../../lib/tinulung-otp.js";
import { clientIp } from "../../../../../lib/tinulung-auth-rate-limit.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  try {
    const result = await requestOtp(body.phone, "LOGIN", { ip: clientIp(request) });
    return ok({
      phone: maskPhone(result.phone),
      channel: result.channel,
      expires_in: result.expires_in,
      message: serverErr(lang, "srv.otp.sent_whatsapp"),
    });
  } catch (err) {
    if (err.code === "INVALID_PHONE")
      return fail(serverErr(lang, "srv.otp.invalid_phone"), 400, err.code);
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
    return dbErrorResponse(err, lang);
  }
}
