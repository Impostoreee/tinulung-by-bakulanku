// GET /api/tinulung/admin/drivers/[id]/documents — admin only.
// Daftar LENGKAP dokumen satu driver (semua baris, terbaru dulu per
// jenis; upload ulang membuat baris baru, baris lama tetap tersimpan
// sebagai riwayat). Dipakai halaman /admin/drivers untuk review
// per-dokumen: tiap baris membawa id, status, alasan penolakan,
// metadata file, dan download_url (file tersimpan) / file_url (tautan
// lama). Status driver keseluruhan + ringkasan dokumen wajib ikut
// dikembalikan supaya admin tidak perlu menebak.
import { ok, fail, serializeDriver, serializeDriverDocument, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { REQUIRED_DOC_TYPES } from "../../../../../../lib/tinulung-helpers.js";

export async function GET(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const driverRes = await query(
      "SELECT * FROM tinulung_drivers WHERE id = $1 LIMIT 1",
      [id],
    );
    if (!driverRes.rows.length) return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");
    const { rows } = await query(
      `SELECT * FROM tinulung_driver_documents
        WHERE driver_id = $1
        ORDER BY created_at DESC`,
      [id],
    );
    const documents = rows.map((r) => serializeDriverDocument(r));
    // Ringkasan status TERBARU per jenis (yang dipakai turunan status).
    const latest = {};
    for (const d of documents) {
      if (!latest[d.doc_type]) latest[d.doc_type] = d;
    }
    const requiredApproved = REQUIRED_DOC_TYPES.every(
      (t) => latest[t]?.status === "APPROVED",
    );
    return ok({
      driver: serializeDriver(driverRes.rows[0], { selfOrAdmin: true }),
      documents,
      latest_by_type: latest,
      required_approved: requiredApproved,
      required_missing: REQUIRED_DOC_TYPES.filter((t) => !latest[t]),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
