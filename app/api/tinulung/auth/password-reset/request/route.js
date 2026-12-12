// POST /api/tinulung/auth/password-reset/request — langkah 1 reset kata sandi.
// Body: { identifier } — email ATAU nomor HP akun.
// Respons SELALU { message } yang sama (200), baik akun ada maupun tidak,
// punya nomor HP maupun tidak, rate limit maupun kirim gagal — supaya
// penyerang tidak bisa menebak akun mana yang terdaftar (anti-enumerasi).
// Bila akun ada dan punya nomor HP terdaftar, kode OTP 6 digit purpose
// 'PASSWORD_RESET' dikirim lewat WhatsApp (5 menit, aturan OTP yang sama
// dengan login). OTP tidak pernah muncul di respons.
import { ok, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requestPasswordReset } from "../../../../../lib/tinulung-password-reset.js";
import { clientIp } from "../../../../../lib/tinulung-auth-rate-limit.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  try {
    await requestPasswordReset(body.identifier, { ip: clientIp(request) });
    return ok({ message: serverErr(lang, "srv.reset.request_generic"), expires_in: 300 });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
