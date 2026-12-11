// POST /api/tinulung/auth/password-reset/email/verify — langkah 2
// reset kata sandi via EMAIL (11 Des 2026). Body: { email, code }.
// Berhasil -> { reset_token, expires_in } — token reset acak sekali
// pakai (15 menit) yang SAMA seperti jalur OTP WhatsApp, jadi langkah
// confirm yang sudah ada (POST .../password-reset/confirm) langsung
// bisa dipakai tanpa perubahan. Gagal -> kode salah / tidak ada kode
// aktif / terlalu banyak percobaan (aturan yang sama dengan kode email
// driver: hash, 15 menit, maks 5 percobaan, sekali pakai).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { verifyCustomerEmailResetCode } from "../../../../../../lib/tinulung-customer-email-reset.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  try {
    const result = await verifyCustomerEmailResetCode(body.email, body.code);
    return ok({
      reset_token: result.resetToken,
      expires_in: result.expires_in,
      message: serverErr(lang, "srv.reset.code_ok"),
    });
  } catch (err) {
    if (err.code === "INVALID_BODY")
      return fail(
        lang === "en"
          ? "Email and the 6-digit code are required."
          : "Email dan kode 6 digit wajib diisi.",
        400,
        err.code,
      );
    if (err.code === "NO_ACTIVE_CODE")
      return fail(serverErr(lang, "srv.otp.no_active_code"), 400, err.code);
    if (err.code === "WRONG_CODE")
      return fail(serverErr(lang, "srv.otp.wrong_code"), 401, err.code);
    if (err.code === "TOO_MANY_ATTEMPTS")
      return fail(serverErr(lang, "srv.otp.too_many_attempts"), 429, err.code);
    return dbErrorResponse(err, lang);
  }
}
