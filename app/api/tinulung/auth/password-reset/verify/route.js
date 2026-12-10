// POST /api/tinulung/auth/password-reset/verify — langkah 2 reset kata sandi.
// Body: { identifier, code } — identifier yang sama dengan langkah request
// (email ATAU nomor HP); nomor HP tujuan dicari server dari akunnya, jadi
// klien tidak perlu tahu nomor HP akun bila reset diminta pakai email.
// Berhasil -> { reset_token, expires_in } — token reset acak sekali pakai
// (15 menit), diterbitkan SEKALI ke pemilik nomor yang lolos OTP; yang
// disimpan di DB hanya HASH-nya. Token dipakai di langkah confirm.
// Gagal -> kode OTP salah / tidak ada kode aktif / terlalu banyak percobaan
// (aturan yang sama dengan OTP login: hash, 5 menit, maks 5 percobaan,
// sekali pakai). OTP login TIDAK bisa dipakai di sini (purpose berbeda).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { verifyResetOtp } from "../../../../../lib/tinulung-password-reset.js";

export async function POST(request) {
  const body = await readJson(request);
  try {
    const result = await verifyResetOtp(body.identifier, body.code);
    return ok({
      reset_token: result.resetToken,
      expires_in: result.expires_in,
      message: "Kode benar. Masukkan kata sandi baru.",
    });
  } catch (err) {
    if (err.code === "INVALID_BODY") return fail(err.message, 400, err.code);
    if (err.code === "INVALID_PURPOSE") return fail(err.message, 400, err.code);
    if (err.code === "NO_ACTIVE_CODE") return fail(err.message, 400, err.code);
    if (err.code === "WRONG_CODE") return fail(err.message, 401, err.code);
    if (err.code === "RATE_LIMITED") return fail(err.message, 429, err.code);
    return dbErrorResponse(err);
  }
}
