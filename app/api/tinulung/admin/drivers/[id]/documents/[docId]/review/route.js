// POST /api/tinulung/admin/drivers/[id]/documents/[docId]/review —
// review SATU dokumen (menggantikan aksi per-driver approve/reject
// untuk verifikasi dokumen). Admin only.
// Body: { status: "APPROVED" | "REJECTED" | "EXPIRED", reason? }
//   - REJECTED WAJIB disertai reason (alasan penolakan, dibaca driver).
//   - EXPIRED: dokumen kedaluwarsa (mis. SIM habis masa berlaku).
//   - APPROVED: dokumen diterima.
// Setelah update, status driver keseluruhan diturunkan ulang dari
// dokumen terbarunya (tinulung_refresh_driver_status, migrasi 004):
// semua 4 wajib APPROVED -> driver APPROVED; ada wajib REJECTED ->
// driver REJECTED; selain itu PENDING. SUSPENDED tidak disentuh.
// Satu transaksi: update dokumen + turunan status + kembalikan keduanya.
import { ok, fail, readJson, serializeDriverDocument, serializeDriver, refreshDriverStatus, dbErrorResponse } from "../../../../../../../../lib/tinulung-helpers.js";
import { requireAdmin } from "../../../../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../../../../lib/tinulung-db.js";
import { DOC_STATUSES } from "../../../../../../../../lib/tinulung-helpers.js";

export async function POST(request, context) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id, docId } = await context.params;
  const body = await readJson(request);
  const status = String(body.status ?? "").trim().toUpperCase();
  if (!DOC_STATUSES.includes(status) || status === "PENDING") {
    return fail("status harus APPROVED, REJECTED, atau EXPIRED.", 400, "INVALID_STATUS");
  }
  const reason = String(body.reason ?? body.rejection_reason ?? "").trim();
  if (status === "REJECTED" && reason.length < 3) {
    return fail("Alasan penolakan wajib diisi (min. 3 karakter) supaya driver tahu apa yang harus diperbaiki.", 400, "REASON_REQUIRED");
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE tinulung_driver_documents
            SET status = $1,
                rejection_reason = $2,
                reviewed_by = $3,
                reviewed_at = now(),
                updated_at = now()
          WHERE id = $4 AND driver_id = $5
          RETURNING *`,
        [status, status === "REJECTED" ? reason : null, auth.user.id, docId, id],
      );
      if (!rows.length) return null;
      const document = rows[0];
      const driverStatus = await refreshDriverStatus(client, id);
      const driverRes = await client.query(
        "SELECT * FROM tinulung_drivers WHERE id = $1 LIMIT 1",
        [id],
      );
      return { document, driverStatus, driver: driverRes.rows[0] ?? null };
    });
    if (!result) return fail("Dokumen tidak ditemukan untuk driver ini.", 404, "NOT_FOUND");
    return ok({
      document: serializeDriverDocument(result.document),
      driver: serializeDriver(result.driver, { selfOrAdmin: true }),
      driver_status: result.driverStatus,
      note:
        result.driverStatus === "APPROVED"
          ? "Semua dokumen wajib disetujui — driver kini APPROVED dan bisa menerima order."
          : result.driverStatus === "REJECTED"
            ? "Ada dokumen wajib ditolak — status driver menjadi REJECTED sampai driver mengunggah ulang dokumen itu."
            : "Status driver menjadi PENDING (masih ada dokumen wajib yang belum disetujui).",
    });
  } catch (err) {
    return dbErrorResponse(err);
  }
}
