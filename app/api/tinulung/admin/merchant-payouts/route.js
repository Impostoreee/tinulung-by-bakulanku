// GET /api/tinulung/admin/merchant-payouts — admin only (Batch E).
// Antrean pencairan otomatis merchant H+1: payout dibuat cron 09.00
// WIB (atau generate manual), admin mentransfer manual ke rekening
// snapshot lalu menandai PAID/FAILED lewat [id]/review.
// ?status=PENDING|PAID|FAILED|ALL (bawaan PENDING).
// Respons: { payouts: [full account + merchant_name/merchant_status,
//   terbaru dulu maks 200], summary: { pending_count, pending_total,
//   paid_count, paid_total, failed_count, failed_total },
//   missing_bank: [merchant APPROVED/SUSPENDED dengan eligible s.d.
//   kemarin >= Rp10.000 tetapi rekening belum lengkap],
//   period_end: kemarin Asia/Jakarta }.
// Nomor rekening penuh hanya keluar di endpoint admin ini (dan
// export/statement admin) — dibutuhkan untuk transfer manual.
import { ok, fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  listAdminMerchantPayouts,
  MERCHANT_PAYOUT_STATUSES,
} from "../../../../lib/tinulung-merchant-payouts.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const status = (
    new URL(request.url).searchParams.get("status") || "PENDING"
  ).toUpperCase();
  if (![...MERCHANT_PAYOUT_STATUSES, "ALL"].includes(status)) {
    return fail(
      "Status pencairan tidak valid. Pilihan: PENDING, PAID, FAILED, ALL.",
      400,
      "INVALID_STATUS",
    );
  }
  try {
    return ok(await listAdminMerchantPayouts({ query }, { status }));
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
