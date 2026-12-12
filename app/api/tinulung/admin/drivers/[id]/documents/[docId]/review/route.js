// POST /api/tinulung/admin/drivers/[id]/documents/[docId]/review —
// review SATU dokumen (menggantikan aksi per-driver approve/reject
// untuk verifikasi dokumen). Admin only.
// Body: { status: "APPROVED" | "REJECTED" | "EXPIRED", reason?, expires_at? }
//   - REJECTED WAJIB disertai reason (alasan penolakan, dibaca driver).
//   - EXPIRED: dokumen kedaluwarsa (mis. SIM habis masa berlaku).
//   - APPROVED: dokumen diterima. SIM/STNK hanya bisa disetujui bila
//     masa berlakunya ada dan tidak lampau (audit 11) — admin bisa
//     mengisi/mengoreksi expires_at di body review (mis. dokumen lama
//     yang diunggah sebelum tanggal wajib); tanpa tanggal yang sah
//     review APPROVED ditolak 400, dokumen tetap PENDING.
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
import { validateDocExpiry } from "../../../../../../../../lib/tinulung-doc-expiry.js";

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
      const existing = await client.query(
        "SELECT * FROM tinulung_driver_documents WHERE id = $1 AND driver_id = $2 LIMIT 1 FOR UPDATE",
        [docId, id],
      );
      if (!existing.rows.length) return null;
      const current = existing.rows[0];
      // Masa berlaku: body review menang atas nilai tersimpan.
      const rawExpiry = body.expires_at ?? current.expires_at;
      let expiresAt = current.expires_at ?? null;
      if (status === "APPROVED" || body.expires_at != null) {
        const expiry = validateDocExpiry(current.doc_type, rawExpiry);
        if (!expiry.ok) {
          const err = new Error(expiry.code);
          err.code = expiry.code;
          err.docType = current.doc_type;
          throw err;
        }
        expiresAt = expiry.expiresAt;
      }
      const { rows } = await client.query(
        `UPDATE tinulung_driver_documents
            SET status = $1,
                rejection_reason = $2,
                reviewed_by = $3,
                reviewed_at = now(),
                expires_at = $6,
                expiry_grace_until = CASE WHEN $6::date IS NULL THEN expiry_grace_until ELSE NULL END,
                updated_at = now()
          WHERE id = $4 AND driver_id = $5
          RETURNING *`,
        [status, status === "REJECTED" ? reason : null, auth.user.id, docId, id, expiresAt],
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
    if (err.code === "EXPIRY_REQUIRED" || err.code === "EXPIRY_PAST" || err.code === "EXPIRY_INVALID") {
      const key =
        err.code === "EXPIRY_REQUIRED"
          ? "srv.driver.expires_required"
          : err.code === "EXPIRY_PAST"
            ? "srv.driver.expires_past"
            : "srv.driver.expires_invalid";
      return fail(serverErr(lang, key), 400, err.code);
    }
    return dbErrorResponse(err, lang);
  }
}
