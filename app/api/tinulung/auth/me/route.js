// GET /api/tinulung/auth/me — profil sesi saat ini (cookie).
// 401 bila tidak ada sesi / sesi kedaluwarsa. Dipakai header/sidebar
// untuk menampilkan nama + saldo setelah login, menggantikan baca
// localStorage 'tinulung-session'.
//
// PATCH /api/tinulung/auth/me — ubah nama dan/atau nomor HP sendiri.
//   Body: { name?, phone?, otp_code? } — field yang tidak dikirim
//   dibiarkan apa adanya. Nama saja -> simpan langsung. Nomor HP berubah
//   -> WAJIB otp_code (kode 6 digit purpose 'PHONE_CHANGE' yang dikirim
//   ke nomor BARU lewat POST /auth/me/phone-otp). Email dan kata sandi
//   TIDAK bisa diubah dari sini. 409 PHONE_TAKEN bila nomor dipakai akun
//   lain. Hanya pelanggan, hanya profilnya sendiri (anti-IDOR).
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAuth, requireCustomer, publicUser } from "../../../../lib/tinulung-auth.js";
import { updateProfile } from "../../../../lib/tinulung-profile.js";

// Kode error tinulung-profile.js / tinulung-otp.js -> kunci kamus
// (pesan asalnya di lib, tidak boleh diedit batch ini).
const PROFILE_CODE_KEYS = {
  INVALID_NAME: "srv.profile.name_invalid",
  NOTHING_TO_UPDATE: "srv.profile.nothing_to_update",
  INVALID_PHONE: "srv.otp.invalid_phone",
  UNAUTHORIZED: "srv.profile.account_not_found",
  OTP_REQUIRED: "srv.profile.otp_required",
  INVALID_BODY: "srv.otp.invalid_body",
  NO_ACTIVE_CODE: "srv.otp.no_active_code",
  WRONG_CODE: "srv.otp.wrong_code",
  RATE_LIMITED: "srv.otp.too_many_attempts",
  PHONE_TAKEN: "srv.profile.phone_taken",
};

export async function GET(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  return ok({ user: publicUser(auth.user) });
}

export async function PATCH(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  try {
    const result = await updateProfile(auth.customer.id, {
      name: body.name,
      phone: body.phone,
      otpCode: body.otp_code,
    });
    return ok({ user: result.user, phone_changed: result.phone_changed });
  } catch (err) {
    if (err && err.status) {
      const key = PROFILE_CODE_KEYS[err.code];
      return fail(
        key ? serverErr(lang, key) : err.message,
        err.status,
        err.code ?? null,
      );
    }
    return dbErrorResponse(err, lang);
  }
}
