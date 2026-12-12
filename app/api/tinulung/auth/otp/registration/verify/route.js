// POST /api/tinulung/auth/otp/registration/verify — langkah 2 verifikasi
// nomor HP saat pendaftaran driver (migrasi 023). Body: { phone, code }.
// Berhasil -> nomor terbukti milik pendaftar (kode ditandai verified_at,
// sekali pakai) + token bukti pendaftaran acak sekali pakai diterbitkan
// (audit 2, migrasi 052; server hanya menyimpan hash-nya). TIDAK membuat
// sesi dan TIDAK membuat akun — pembuatan akun tetap di POST /drivers,
// yang WAJIB menerima registration_token itu dan mengonsumsinya atomik
// bersama pembuatan driver. Token terikat nomor + purpose REGISTRATION
// dan kedaluwarsa bersama jendela bukti 10 menit.
import { ok, fail, readJson, maskPhone, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { verifyOtp, OTP_VERIFIED_WINDOW_MINUTES } from "../../../../../../lib/tinulung-otp.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  try {
    const { phone, registrationToken } = await verifyOtp(body.phone, body.code, "REGISTRATION");
    return ok({
      phone: maskPhone(phone),
      registration_token: registrationToken,
      expires_in: OTP_VERIFIED_WINDOW_MINUTES * 60,
      message: serverErr(lang, "srv.driver.phone_verified"),
    });
  } catch (err) {
    if (err.code === "INVALID_BODY")
      return fail(serverErr(lang, "srv.otp.invalid_body"), 400, err.code);
    if (err.code === "INVALID_PURPOSE")
      return fail(serverErr(lang, "srv.otp.invalid_purpose"), 400, err.code);
    if (err.code === "NO_ACTIVE_CODE")
      return fail(serverErr(lang, "srv.otp.no_active_code"), 400, err.code);
    if (err.code === "WRONG_CODE")
      return fail(serverErr(lang, "srv.otp.wrong_code"), 401, err.code);
    if (err.code === "RATE_LIMITED")
      return fail(serverErr(lang, "srv.otp.too_many_attempts"), 429, err.code);
    return dbErrorResponse(err, lang);
  }
}
