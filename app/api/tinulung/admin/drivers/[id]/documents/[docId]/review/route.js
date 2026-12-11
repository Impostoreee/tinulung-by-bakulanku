// POST /api/tinulung/admin/drivers/[id]/documents/[docId]/review —
// review SATU dokumen (menggantikan aksi per-driver approve/reject
// untuk verifikasi dokumen). Admin only.
// Body: { status: "APPROVED" | "REJECTED" | "EXPIRED", reason? }
//   - REJECTED WAJIB disertai reason (alasan penolakan, dibaca driver).
//   - EXPIRED: dokumen kedaluwarsa (mis. SIM habis masa berlaku).
//   - APPROVED: dokumen diterima.
// Setelah update, status driver keseluruhan diturunkan ulang dari
// dokumen terbarunya (tinulung_refresh_driver_status, migrasi 004):
// semua 5 wajib APPROVED -> driver APPROVED; ada wajib REJECTED ->
// driver REJECTED; selain itu PENDING. SUSPENDED tidak disentuh.
// Satu transaksi: update dokumen + turunan status + kembalikan keduanya.
// Driver yang menjadi APPROVED menerima promo saldo bonus Rp25.000
// bila termasuk 50 penerima pertama (Andrea 11 Des 2026, idempoten
// promo-first50:<driver_id>, aman balapan lewat kunci advisory).
import { ok, fail, readJson, serializeDriverDocument, serializeDriver, refreshDriverStatus, grantDriverPromoIfEligible, dbErrorResponse } from "../../../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../../../../lib/tinulung-db.js";
import { DOC_STATUSES } from "../../../../../../../../lib/tinulung-helpers.js";

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id, docId } = await context.params;
  const body = await readJson(request);
  const status = String(body.status ?? "").trim().toUpperCase();
  if (!DOC_STATUSES.includes(status) || status === "PENDING") {
    return fail(serverErr(lang, "srv.admin.doc_review_status"), 400, "INVALID_STATUS");
  }
  const reason = String(body.reason ?? body.rejection_reason ?? "").trim();
  if (status === "REJECTED" && reason.length < 3) {
    return fail(serverErr(lang, "srv.admin.doc_review_reason"), 400, "REASON_REQUIRED");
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
      const promo =
        driverStatus === "APPROVED"
          ? await grantDriverPromoIfEligible(client, id)
          : null;
      const driverRes = await client.query(
        "SELECT * FROM tinulung_drivers WHERE id = $1 LIMIT 1",
        [id],
      );
      return { document, driverStatus, driver: driverRes.rows[0] ?? null, promo };
    });
    if (!result) return fail(serverErr(lang, "srv.admin.doc_not_found"), 404, "NOT_FOUND");
    return ok({
      document: serializeDriverDocument(result.document),
      driver: serializeDriver(result.driver, { selfOrAdmin: true }),
      driver_status: result.driverStatus,
      promo: result.promo
        ? {
            granted: result.promo.granted,
            amount: result.promo.amount,
            remaining: result.promo.remaining,
          }
        : null,
      note:
        result.driverStatus === "APPROVED"
          ? serverErr(lang, "srv.admin.doc_review_approved")
          : result.driverStatus === "REJECTED"
            ? serverErr(lang, "srv.admin.doc_review_rejected")
            : serverErr(lang, "srv.admin.doc_review_pending"),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
