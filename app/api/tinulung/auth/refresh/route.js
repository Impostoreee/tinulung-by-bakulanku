// POST /api/tinulung/auth/refresh — perpanjang sesi dengan refresh token.
// Cookie `tinulung_refresh` (30 hari) dirotasi: refresh lama dicabut,
// sesi baru dibuat (access 60 mnt + refresh baru). Dipakai klien
// (tinulung-api.js) sekali saat API menjawab 401 karena access habis.
// 401 bila refresh tidak ada / kedaluwarsa / sudah dicabut.
import { ok, fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  refreshSession,
  attachSessionCookies,
  publicUser,
} from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

export async function POST(request) {
  const lang = await getServerLang();
  let tokens;
  try {
    tokens = await refreshSession(request);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
  if (!tokens) {
    return fail(serverErr(lang, "srv.auth.refresh_invalid"), 401, "UNAUTHORIZED");
  }
  const { rows } = await query(
    "SELECT id, role, name, email, phone FROM tinulung_users WHERE id = $1 LIMIT 1",
    [tokens.session.user_id],
  ).catch(() => ({ rows: [] }));
  const res = ok({
    user: publicUser(rows[0] ? { ...rows[0], driver_id: tokens.session.driver_id } : null),
  });
  return attachSessionCookies(res, tokens);
}
