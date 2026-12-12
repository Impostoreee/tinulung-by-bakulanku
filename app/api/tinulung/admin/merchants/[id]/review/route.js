// POST /api/tinulung/admin/merchants/[id]/review — admin only.
// Verifikasi manual merchant T Merchant (keputusan Andrea).
// Body { status: "APPROVED"|"REJECTED"|"SUSPENDED", reason? }.
// Transisi sah saja (MERCHANT_REVIEW_TRANSITIONS, selaras UI admin):
//   PENDING   -> APPROVED | REJECTED (reason wajib untuk REJECTED)
//   APPROVED  -> SUSPENDED (reason wajib; aktif=false, is_open=false)
//   REJECTED  -> APPROVED (aktifkan kembali)
//   SUSPENDED -> APPROVED (buka penangguhan)
// Transisi lain (termasuk status sama) -> 409 INVALID_TRANSITION.
// APPROVED: aktif=true, rejection_reason=NULL, dan nama pemilik
// rekening WAJIB sama nama KTP pemilik — nama pemilik/rekening
// kosong pun ditolak (cek KTP tidak dilewati diam-diam).
// reviewed_at + reviewed_by (admin peninjau, migrasi 048) selalu
// dicatat. Baris merchant dikunci FOR UPDATE dalam transaksi yang
// sama dengan cek transisi + KTP + update (anti balapan dua admin).
// Merchant tidak ditemukan -> 404. Respons { merchant } serialize
// admin (nomor rekening penuh + reviewed_by).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../../lib/tinulung-db.js";
import {
  serializeMerchant,
  accountHolderMatchesKtp,
  isValidMerchantReviewTransition,
  UUID_RE,
} from "../../../../../../lib/tinulung-merchant.js";

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const merchantId = params?.id;
  if (!UUID_RE.test(String(merchantId ?? ""))) {
    return fail(serverErr(lang, "srv.merchant.admin_not_found"), 404, "MERCHANT_NOT_FOUND");
  }
  const body = await readJson(request);
  const status = typeof body?.status === "string" ? body.status.toUpperCase() : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!["APPROVED", "REJECTED", "SUSPENDED"].includes(status)) {
    return fail(serverErr(lang, "srv.merchant.admin_review_status_invalid"), 400, "INVALID_STATUS");
  }
  if (status !== "APPROVED" && !reason) {
    return fail(serverErr(lang, "srv.merchant.admin_review_reason_required"), 400, "REASON_REQUIRED");
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows: currentRows } = await client.query(
        `SELECT m.*, u.name AS owner_name, u.email AS owner_email,
                u.phone AS owner_phone
           FROM tinulung_food_merchants m
           LEFT JOIN tinulung_users u ON u.id = m.owner_user_id
          WHERE m.id = $1
          FOR UPDATE OF m`,
        [merchantId],
      );
      const current = currentRows[0] ?? null;
      if (!current) return { error: "not_found" };
      if (!isValidMerchantReviewTransition(current.status, status)) {
        return { error: "invalid_transition", from: current.status };
      }
      // Aturan Andrea: nama rekening pencairan wajib sama dengan
      // nama KTP pemilik — merchant yang tidak sama (atau datanya
      // kosong) tidak boleh disetujui.
      if (
        status === "APPROVED" &&
        !accountHolderMatchesKtp(current.owner_name, current.account_holder)
      ) {
        return { error: "ktp_mismatch" };
      }
      const sets =
        status === "APPROVED"
          ? "status = $2, aktif = true, rejection_reason = NULL"
          : status === "REJECTED"
            ? "status = $2, aktif = false, rejection_reason = $3"
            : "status = $2, aktif = false, is_open = false, rejection_reason = $3";
      const values =
        status === "APPROVED"
          ? [merchantId, status, auth.user.id]
          : [merchantId, status, reason, auth.user.id];
      const reviewedByParam = status === "APPROVED" ? "$3" : "$4";
      const { rows } = await client.query(
        `UPDATE tinulung_food_merchants
            SET ${sets}, reviewed_at = now(),
                reviewed_by = ${reviewedByParam}, updated_at = now()
          WHERE id = $1
          RETURNING *`,
        values,
      );
      return {
        merchant: {
          ...rows[0],
          owner_name: current.owner_name,
          owner_email: current.owner_email,
          owner_phone: current.owner_phone,
        },
      };
    });
    if (result.error === "not_found") {
      return fail(serverErr(lang, "srv.merchant.admin_not_found"), 404, "MERCHANT_NOT_FOUND");
    }
    if (result.error === "invalid_transition") {
      return fail(
        serverErr(lang, "srv.merchant.admin_review_transition_invalid", {
          from: result.from ?? "-",
          to: status,
        }),
        409,
        "INVALID_TRANSITION",
      );
    }
    if (result.error === "ktp_mismatch") {
      return fail(
        serverErr(lang, "srv.merchant.account_holder_mismatch_ktp"),
        400,
        "ACCOUNT_HOLDER_MISMATCH_KTP",
      );
    }
    return ok({ merchant: serializeMerchant(result.merchant, { admin: true }) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
