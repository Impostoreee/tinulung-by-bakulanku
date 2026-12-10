// POST /api/tinulung/auth/email — masuk / daftar email + kata sandi
// (jalur email yang sudah ada, kini dengan kata sandi yang benar-benar
// diperiksa di server — sebelumnya DashboardAuth hanya mencocokkan
// akun yang tersimpan di localStorage perangkat).
// Body: { mode: 'masuk' | 'daftar', email, password, name?, phone? }.
// mode 'daftar': name wajib; phone opsional (E.164 bila diisi).
// mode 'masuk': akun yang belum punya kata sandi (akun Google/OTP lama)
//   tidak bisa masuk lewat jalur ini — pakai Google / OTP.
// Berhasil -> cookie sesi httpOnly + { user }.
// CATATAN MIGRASI: akun lokal lama (hanya ada di localStorage perangkat,
// belum pernah terdaftar di server) harus daftar ulang di sini —
// kata sandi lama tidak pernah tersimpan di server, jadi tidak ada
// yang bisa diverifikasi.
import { ok, fail, readJson, normalizePhone, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  loginByEmail,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../lib/tinulung-auth.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  const mode = String(body.mode ?? "masuk").trim().toLowerCase();
  if (!["masuk", "daftar"].includes(mode)) {
    return fail(serverErr(lang, "srv.auth.mode_invalid"), 400, "INVALID_BODY");
  }
  const name = body.name ? String(body.name).trim().slice(0, 80) : null;
  if (mode === "daftar" && !name) {
    return fail(serverErr(lang, "srv.auth.name_required"), 400, "INVALID_BODY");
  }
  let phone = null;
  if (body.phone) {
    phone = normalizePhone(body.phone);
    if (!phone) return fail(serverErr(lang, "srv.auth.phone_invalid"), 400, "INVALID_PHONE");
  }
  try {
    const result = await loginByEmail({
      mode,
      email: body.email,
      password: body.password,
      name,
      phone,
      lang,
    });
    if (result.error) return result.error;
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: result.user.id,
      role: result.user.role,
      driverId: null,
      userAgent: meta.userAgent,
      ip: meta.ip,
    });
    const res = ok({
      user: publicUser(result.user),
      message:
        mode === "daftar"
          ? serverErr(lang, "srv.auth.signup_welcome")
          : serverErr(lang, "srv.auth.signin_ok"),
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
