// POST /api/tinulung/admin/drivers/[id]/approve — admin only.
//
// DEPRECATED (migrasi 004): verifikasi kini PER DOKUMEN lewat
// POST /admin/drivers/[id]/documents/[docId]/review — status driver
// diturunkan otomatis dari dokumennya (semua 5 wajib APPROVED ->
// driver APPROVED). Endpoint ini dipertahankan untuk kompatibilitas,
// tapi TIDAK LAGI menyetujui membabi buta: bila ada dokumen wajib
// yang belum APPROVED, menjawab 409 + daftar yang kurang (pakai
// review per-dokumen untuk menyetujuinya). Bila semua sudah APPROVED,
// endpoint ini hanya menegaskan status (idempotent).
import {
  ok,
  fail,
  serializeDriver,
  dbErrorResponse,
  grantDriverPromoIfEligible,
} from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../../lib/tinulung-db.js";
import { REQUIRED_DOC_TYPES } from "../../../../../../lib/tinulung-helpers.js";

export async function POST(request, context) {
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
    if (driverRes.rows[0].status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.admin.driver_suspended"), 409, "SUSPENDED");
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
        serverErr(lang, "srv.admin.docs_missing", { missing: missing.join(", ") }),
        409,
        "DOCS_NOT_APPROVED",
      );
    }
    // Promo 50 driver pertama (Andrea 11 Des 2026): bonus Rp25.000
    // dikredit ke DRIVER_BONUS saat driver menjadi APPROVED —
    // idempoten + aman balapan (grantDriverPromoIfEligible).
    const { driver, promo } = await withTransaction(async (client) => {
      const updated = await client.query(
        `UPDATE tinulung_drivers
            SET status = 'APPROVED', status_reason = NULL, updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [id],
      );
      const promo = await grantDriverPromoIfEligible(client, id);
      return { driver: updated.rows[0], promo };
    });
    return ok({
      driver: serializeDriver(driver, { selfOrAdmin: true }),
      promo: { granted: promo.granted, amount: promo.amount, remaining: promo.remaining },
      note: serverErr(lang, "srv.admin.approve_deprecated_note"),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
