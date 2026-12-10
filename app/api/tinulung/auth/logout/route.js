// POST /api/tinulung/auth/logout — cabut sesi saat ini.
// Mencabut sesi access dari cookie (revoked_at) dan menghapus kedua
// cookie di klien. Selalu menjawab ok — logout tidak boleh gagal
// hanya karena sesi sudah kedaluwarsa.
import { ok } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { getSession, revokeSession, clearSessionCookies } from "../../../../lib/tinulung-auth.js";

export async function POST(request) {
  const lang = await getServerLang();
  const found = await getSession(request).catch(() => null);
  if (found) await revokeSession(found.session.id);
  const res = ok({ message: serverErr(lang, "srv.auth.signout_ok") });
  return clearSessionCookies(res);
}
