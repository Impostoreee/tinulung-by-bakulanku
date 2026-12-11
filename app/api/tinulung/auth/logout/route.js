// POST /api/tinulung/auth/logout — cabut sesi saat ini.
// Mencabut baris sesi dari cookie access DAN/ATAU refresh (inspeksi
// #36: access kedaluwarsa tidak boleh meninggalkan refresh 30 hari
// yang masih hidup) dan menghapus kedua cookie di klien. Selalu
// menjawab ok — logout tidak boleh gagal hanya karena sesi sudah
// kedaluwarsa.
import { ok } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { revokeSessionByRequest, clearSessionCookies } from "../../../../lib/tinulung-auth.js";

export async function POST(request) {
  const lang = await getServerLang();
  await revokeSessionByRequest(request);
  const res = ok({ message: serverErr(lang, "srv.auth.signout_ok") });
  return clearSessionCookies(res);
}
