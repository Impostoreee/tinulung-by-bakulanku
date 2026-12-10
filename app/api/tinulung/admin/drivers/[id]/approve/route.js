// POST /api/tinulung/admin/drivers/[id]/approve — admin only.
//
// DEPRECATED (migrasi 004): verifikasi kini PER DOKUMEN lewat
// POST /admin/drivers/[id]/documents/[docId]/review — status driver
// diturunkan otomatis dari dokumennya (semua 4 wajib APPROVED ->
// driver APPROVED). Endpoint ini dipertahankan untuk kompatibilitas,
// tapi TIDAK LAGI menyetujui membabi buta: bila ada dokumen wajib
// yang belum APPROVED, menjawab 409 + daftar yang kurang (pakai
// review per-dokumen untuk menyetujuinya). Bila semua sudah APPROVED,
// endpoint ini hanya menegaskan status (idempotent).
import { ok, fail, serializeDriver, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { REQUIRED_DOC_TYPES } from "../../../../../../lib/tinulung-helpers.js";

export async function POST(request, context) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const driverRes = await query(
      "SELECT * FROM tinulung_drivers WHERE id = $1 LIMIT 1",
      [id],
    );
    if (!driverRes.rows.length) return fail("Driver tidak ditemukan.", 404, "NOT_FOUND");
    if (driverRes.rows[0].status === "SUSPENDED") {
      return fail("Driver SUSPENDED — buka penangguhan dulu lewat aksi admin (bukan approve).", 409, "SUSPENDED");
    }
    const { rows } = await query(
      `SELECT doc_type, status FROM (
         SELECT DISTINCT ON (doc_type) doc_type, status
           FROM tinulung_driver_documents
          WHERE driver_id = $1
          ORDER BY doc_type, created_at DESC
       ) latest`,
      [id],
    );
    const latest = Object.fromEntries(rows.map((r) => [r.doc_type, r.status]));
    const missing = REQUIRED_DOC_TYPES.filter((t) => latest[t] !== "APPROVED");
    if (missing.length > 0) {
      return fail(
        `Dokumen wajib belum disetujui: ${missing.join(", ")}. Setujui per dokumen dulu lewat review dokumen.`,
        409,
        "DOCS_NOT_APPROVED",
      );
    }
    const updated = await query(
      `UPDATE tinulung_drivers
          SET status = 'APPROVED', updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id],
    );
    return ok({
      driver: serializeDriver(updated.rows[0], { selfOrAdmin: true }),
      note: "Endpoint per-driver ini deprecated — pakai review per-dokumen.",
    });
  } catch (err) {
    return dbErrorResponse(err);
  }
}
