// GET /api/tinulung/auth/sessions — riwayat masuk (sesi milik sendiri).
//      Anti-IDOR: user_id selalu dari sesi server (auth.user.id), tidak
//      pernah dari query/body. Hanya 20 sesi terbaru. Token hash dan
//      ip_address TIDAK PERNAH dikembalikan; lokasi tidak tersimpan di
//      tabel, jadi tidak ada kolom lokasi. `device` = label hasil parse
//      user_agent (deviceLabelFromUserAgent) — tanpa mengarang model
//      perangkat. `revoked` = revoked_at terisi; `is_current` = sesi
//      yang sedang dipakai saat ini.
import { ok, fail, dbErrorResponse, deviceLabelFromUserAgent } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../lib/tinulung-gateway.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT id, user_agent, created_at, last_used_at, expires_at, revoked_at
         FROM tinulung_sessions
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [auth.user.id],
    );
    const currentId = auth.session?.id ?? null;
    return ok({
      sessions: rows.map((row) => ({
        id: row.id,
        device: deviceLabelFromUserAgent(row.user_agent),
        created_at: row.created_at ?? null,
        last_used_at: row.last_used_at ?? null,
        expires_at: row.expires_at ?? null,
        revoked: row.revoked_at != null,
        is_current: currentId != null && row.id === currentId,
      })),
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail(serverErr(lang, "srv.auth.sessions_unavailable"), 503, "SESSIONS_NOT_AVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}
