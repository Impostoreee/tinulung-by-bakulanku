// POST /api/tinulung/admin/drivers/[id]/reject — admin only.
// Driver -> REJECTED (pendaftaran ditolak). Body opsional: { reason }.
//
// DEPRECATED (migrasi 004): penolakan kini PER DOKUMEN lewat
// POST /admin/drivers/[id]/documents/[docId]/review dengan alasan
// penolakan yang WAJIB dan dibaca driver. Endpoint per-driver ini
// dipertahankan untuk kompatibilitas; reason yang dikirim ke sini
// kini disimpan ke status_reason (migrasi 051) dan dibaca driver di
// portalnya — pakai review per-dokumen bila driver perlu tahu
// dokumen mana yang ditolak dan kenapa.
import { ok, fail, readJson, serializeDriver, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { normalizeDriverStatusReason } from "../../../../../../lib/tinulung-driver-status.js";

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const reason = normalizeDriverStatusReason(body.reason ?? body.status_reason);
  try {
    const { rows } = await query(
      `UPDATE tinulung_drivers
          SET status = 'REJECTED', status_reason = $2,
              is_online = false, updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id, reason],
    );
    if (!rows.length) return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");
    return ok({ driver: serializeDriver(rows[0], { selfOrAdmin: true }) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
