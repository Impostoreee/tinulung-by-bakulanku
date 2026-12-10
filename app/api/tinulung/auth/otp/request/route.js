// POST /api/tinulung/auth/otp/request — minta kode OTP login nomor HP.
// Body: { phone }. Respons: { phone (E.164, termasker di klien), channel,
// expires_in } — TIDAK PERNAH berisi kode OTP.
// Aturan: cooldown 60 dtk, maks 5x/jam, kode 6 digit hash + 5 menit
// (lihat app/lib/tinulung-otp.js). Provider WhatsApp Bakulanku;
// bila belum terkonfigurasi -> 503 OTP_NOT_CONFIGURED, bila kirim
// gagal -> 502 OTP_SEND_FAILED.
import { ok, fail, readJson, maskPhone, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { requestOtp } from "../../../../../lib/tinulung-otp.js";

export async function POST(request) {
  const body = await readJson(request);
  try {
    const result = await requestOtp(body.phone);
    return ok({
      phone: maskPhone(result.phone),
      channel: result.channel,
      expires_in: result.expires_in,
      message: "Kode OTP dikirim lewat WhatsApp. Berlaku 5 menit.",
    });
  } catch (err) {
    if (err.code === "INVALID_PHONE") return fail(err.message, 400, err.code);
    if (err.code === "RATE_LIMITED" || err.code === "COOLDOWN") {
      const res = fail(err.message, 429, err.code);
      if (err.retryAfter) res.headers.set("Retry-After", String(err.retryAfter));
      return res;
    }
    if (err.code === "OTP_NOT_CONFIGURED") return fail(err.message, 503, err.code);
    if (err.code === "OTP_SEND_FAILED") return fail(err.message, 502, err.code);
    return dbErrorResponse(err);
  }
}
