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
import { requireCustomer } from "../../../../../lib/tinulung-auth.js";
import { requestPhoneChangeOtp } from "../../../../../lib/tinulung-profile.js";

export async function POST(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  try {
    const r = await requestPhoneChangeOtp(auth.customer.id, body.phone);
    return ok({ phone: r.masked_phone, expires_in: r.expires_in });
  } catch (err) {
    if (err && err.status) {
      return fail(err.message, err.status, err.code ?? null);
    }
    if (err && err.code === "23514") {
      return fail(
        "Verifikasi nomor HP belum tersedia. Coba lagi nanti.",
        503,
        "OTP_PURPOSE_NOT_AVAILABLE",
      );
    }
    return dbErrorResponse(err);
  }
}
