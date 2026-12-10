// POST /api/tinulung/auth/google — login Google (jalur yang sudah ada,
// kini diverifikasi di server, bukan decode di klien).
// Body: { id_token } (credential dari Google Identity Services).
// Server memverifikasi id_token ke Google (aud = Client ID Tinulung,
// iss, exp), lalu cari/buat user dari google_sub dan membuat sesi
// cookie httpOnly. TIDAK PERNAH percaya payload JWT yang di-decode
// klien tanpa verifikasi.
// Akun Google yang emailnya sama dengan akun email yang sudah ada akan
// ditautkan (google_sub menempel ke akun itu).
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  verifyGoogleIdToken,
  findOrCreateUserByGoogle,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../lib/tinulung-auth.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  if (!body.id_token) {
    return fail(serverErr(lang, "srv.auth.google_token_required"), 400, "INVALID_BODY");
  }
  try {
    const profile = await verifyGoogleIdToken(body.id_token);
    if (!profile) {
      return fail(serverErr(lang, "srv.auth.google_token_invalid"), 401, "INVALID_GOOGLE_TOKEN");
    }
    const user = await findOrCreateUserByGoogle(profile);
    if (!user) {
      return fail(serverErr(lang, "srv.auth.google_link_failed"), 500, "INTERNAL");
    }
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: user.id,
      role: user.role,
      driverId: null,
      userAgent: meta.userAgent,
      ip: meta.ip,
    });
    const res = ok({
      user: publicUser(user),
      message: serverErr(lang, "srv.auth.google_signin_ok"),
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
