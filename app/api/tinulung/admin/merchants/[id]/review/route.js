// POST /api/tinulung/admin/merchants/[id]/review — admin only.
// Verifikasi manual merchant T Merchant (keputusan Andrea).
// Body { status: "APPROVED"|"REJECTED"|"SUSPENDED", reason? }.
//   APPROVED  -> status=APPROVED, aktif=true, rejection_reason=NULL.
//   REJECTED  -> aktif=false, rejection_reason=reason (wajib).
//   SUSPENDED -> aktif=false, is_open=false, rejection_reason=reason
//                (wajib; outlet langsung tutup).
// reviewed_at/updated_at selalu now(). Merchant tidak ditemukan -> 404.
// Respons { merchant } serialize admin (nomor rekening penuh).
// Kolom status/aktif/is_open/rejection_reason/reviewed_at/updated_at/
// owner_user_id dibuat migrasi 034 (backend).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import {
  serializeMerchant,
  accountHolderMatchesKtp,
} from "../../../../../../lib/tinulung-merchant.js";

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const merchantId = params?.id;
  const body = await readJson(request);
  const status = typeof body?.status === "string" ? body.status.toUpperCase() : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!["APPROVED", "REJECTED", "SUSPENDED"].includes(status)) {
    return fail(serverErr(lang, "srv.merchant.admin_review_status_invalid"), 400, "INVALID_STATUS");
  }
  if (status !== "APPROVED" && !reason) {
    return fail(serverErr(lang, "srv.merchant.admin_review_reason_required"), 400, "REASON_REQUIRED");
  }
  // Set kolom per keputusan — string tetap (bukan dari input), nilai
  // reason/status tetap lewat parameter.
  const sets =
    status === "APPROVED"
      ? "status = $2, aktif = true, rejection_reason = NULL"
      : status === "REJECTED"
        ? "status = $2, aktif = false, rejection_reason = $3"
        : "status = $2, aktif = false, is_open = false, rejection_reason = $3";
  const values = status === "APPROVED" ? [merchantId, status] : [merchantId, status, reason];
  try {
    // Aturan Andrea: nama rekening pencairan wajib sama dengan nama
    // KTP pemilik — merchant yang tidak sama tidak boleh disetujui.
    if (status === "APPROVED") {
      const { rows: cek } = await query(
        `SELECT m.account_holder, u.name AS owner_name
           FROM tinulung_food_merchants m
           LEFT JOIN tinulung_users u ON u.id = m.owner_user_id
          WHERE m.id = $1`,
        [merchantId],
      );
      if (cek.length === 0) {
        return fail(serverErr(lang, "srv.merchant.admin_not_found"), 404, "MERCHANT_NOT_FOUND");
      }
      if (
        cek[0].owner_name &&
        cek[0].account_holder &&
        !accountHolderMatchesKtp(cek[0].owner_name, cek[0].account_holder)
      ) {
        return fail(
          serverErr(lang, "srv.merchant.account_holder_mismatch_ktp"),
          400,
          "ACCOUNT_HOLDER_MISMATCH_KTP",
        );
      }
    }
    const { rows } = await query(
      `WITH upd AS (
         UPDATE tinulung_food_merchants
            SET ${sets}, reviewed_at = now(), updated_at = now()
          WHERE id = $1
          RETURNING *
       )
       SELECT upd.*,
              u.name  AS owner_name,
              u.email AS owner_email,
              u.phone AS owner_phone
         FROM upd
         LEFT JOIN tinulung_users u ON u.id = upd.owner_user_id`,
      values,
    );
    if (rows.length === 0) {
      return fail(serverErr(lang, "srv.merchant.admin_not_found"), 404, "MERCHANT_NOT_FOUND");
    }
    return ok({ merchant: serializeMerchant(rows[0], { admin: true }) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
