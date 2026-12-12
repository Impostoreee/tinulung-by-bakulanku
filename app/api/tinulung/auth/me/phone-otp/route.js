// POST /api/tinulung/auth/me/phone-otp — langkah 1 ganti nomor HP:
// minta kode verifikasi ke nomor HP BARU (purpose 'PHONE_CHANGE',
// migrasi 015). Body: { phone } — nomor baru (08/+62).
// Kode 6 digit dikirim lewat WhatsApp, berlaku 5 menit, cooldown
// 60 detik, maks 5 percobaan (aturan OTP yang sama dengan login /
// reset). Respons tidak pernah berisi kode — hanya nomor termasker +
// expires_in. 409 PHONE_TAKEN bila nomor dipakai akun lain;
// 400 PHONE_UNCHANGED bila nomor sama dengan yang terdaftar.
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
import { requireCustomer } from "../../../../../lib/tinulung-auth.js";
import { requestPhoneChangeOtp } from "../../../../../lib/tinulung-profile.js";
import { clientIp } from "../../../../../lib/tinulung-auth-rate-limit.js";

// Kode error tinulung-profile.js / tinulung-otp.js -> kunci kamus
// (pesan asalnya di lib, tidak boleh diedit batch ini).
const PHONE_OTP_CODE_KEYS = {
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
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  try {
    const r = await requestPhoneChangeOtp(auth.customer.id, body.phone, {
      ip: clientIp(request),
    });
    return ok({ phone: r.masked_phone, expires_in: r.expires_in });
  } catch (err) {
    if (err && err.status) {
      const key = PHONE_OTP_CODE_KEYS[err.code];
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
