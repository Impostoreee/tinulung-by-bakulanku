// GET /api/tinulung/admin/merchant-payouts/[id]/statement — admin
// only (Batch E). Statement periode payout ini (period_start s.d.
// period_end): rincian order COMPLETED merchant (food_total/komisi/
// bersih/cara bayar/credited_amount; Tunai terpisah cash_net dan
// tidak masuk payout) + totals + payout terkait.
// Respons { payout: full account + merchant_name/merchant_status,
// statement: { merchant_id, period_start_date, period_end_date,
//   orders, totals, payout } } — statement sama seperti yang dilihat
// merchant, kecuali payout di dalamnya full account (admin).
import { ok, fail, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { UUID_RE } from "../../../../../../lib/tinulung-merchant.js";
import {
  buildMerchantStatement,
  getMerchantPayoutById,
  serializeMerchantPayoutAdmin,
} from "../../../../../../lib/tinulung-merchant-payouts.js";

export async function GET(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const payoutId = params?.id;
  if (!UUID_RE.test(String(payoutId ?? ""))) {
    return fail("Pencairan tidak ditemukan.", 404, "PAYOUT_NOT_FOUND");
  }
  try {
    const payout = await getMerchantPayoutById({ query }, payoutId);
    if (!payout) {
      return fail("Pencairan tidak ditemukan.", 404, "PAYOUT_NOT_FOUND");
    }
    const serialized = serializeMerchantPayoutAdmin(payout);
    const periodEnd = serialized.period_end_date;
    const statement = await buildMerchantStatement(
      { query },
      { merchantId: payout.merchant_id, periodEnd, admin: true },
    );
    return ok({
      payout: serialized,
      statement,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
