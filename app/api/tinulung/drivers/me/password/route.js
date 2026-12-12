// POST /api/tinulung/drivers/me/password — buat/ganti kata sandi
// driver (Edit Profil). Body: { current_password?, otp_code?,
// password, password_confirm }.
// Verifikasi: kata sandi lama (bila driver sudah punya kata sandi)
// ATAU kode OTP yang dikirim ke nomor HP sekarang (POST
// /drivers/me/password-otp, purpose 'PASSWORD_RESET'). Salah satu
// wajib diisi. Kata sandi baru min 8, maks 128 karakter, harus sama
// dengan konfirmasi, dan tidak boleh sama dengan kata sandi lama.
// Kata sandi disimpan sebagai hash scrypt di tinulung_users
// (password_hash — kolom yang sama dengan akun pelanggan); TIDAK ada
// kolom kata sandi di tinulung_drivers. Sesi LAIN dicabut sesudah
// ganti kata sandi (audit 10); sesi sekarang tetap hidup.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { getDriver, getSession } from "../../../../../lib/tinulung-auth.js";
import { setDriverPassword } from "../../../../../lib/tinulung-driver-profile.js";

const CODE_KEYS = {
  UNAUTHORIZED: "srv.auth.unauthorized",
  NOT_FOUND: "srv.driver.not_found",
  NO_PHONE: "srv.driver.no_phone",
  OTP_REQUIRED: "srv.profile.otp_required",
  VERIFICATION_REQUIRED: "srv.driver.verification_required",
  WRONG_CURRENT_PASSWORD: "srv.driver.wrong_current_password",
  PASSWORD_TOO_SHORT: "srv.driver.password_too_short",
  PASSWORD_TOO_LONG: "srv.driver.password_too_long",
  PASSWORD_MISMATCH: "srv.driver.password_mismatch",
  PASSWORD_SAME_AS_OLD: "srv.driver.password_same_as_old",
  NO_ACTIVE_CODE: "srv.otp.no_active_code",
  WRONG_CODE: "srv.otp.wrong_code",
  RATE_LIMITED: "srv.otp.too_many_requests",
  INVALID_BODY: "srv.otp.invalid_body",
};

export async function POST(request) {
  const lang = await getServerLang();
  const driver = await getDriver(request);
  if (!driver) return fail(serverErr(lang, "srv.auth.unauthorized"), 401, "UNAUTHORIZED");
  const body = await readJson(request);
  try {
    const session = await getSession(request).catch(() => null);
    const r = await setDriverPassword(driver.id, {
      currentSessionId: session?.session?.id ?? null,
      currentPassword: body.current_password,
      otpCode: body.otp_code,
      password: body.password,
      passwordConfirm: body.password_confirm,
    });
    return ok({
      password_set: r.password_set,
      had_password: r.had_password,
      sessions_revoked: r.sessions_revoked ?? 0,
      old_contact_notified: r.old_contact_notified ?? false,
      notification_channels: r.notification_channels ?? [],
      message: serverErr(lang, "srv.driver.password_saved"),
    });
  } catch (err) {
    if (err && err.status) {
      const key = CODE_KEYS[err.code];
      return fail(
        key ? serverErr(lang, key) : err.message,
        err.status,
        err.code ?? null,
      );
    }
    return dbErrorResponse(err, lang);
  }
}
