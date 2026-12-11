// GET /api/tinulung/merchants/me/reviews?merchant_id= — ulasan
// warung satu outlet terpilih (Batch F Fase 3). STAFF boleh melihat
// (izin reviews.view); membalas khusus MANAGER+ di route reply.
// merchant_id kosong = outlet pertama yang bisa diakses sesi.
// Anti-IDOR: outlet tanpa akses -> 404. Nama pelanggan tersamar,
// tanpa HP/email; ulasan tersembunyi admin = tanda saja tanpa isi.
// Respons { merchant_id, role, rating_avg, rating_count, reviews }.
import { ok, fail, pagination, pageMeta, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../../lib/tinulung-gateway.js";
import { requireMerchantPermission } from "../../../../../lib/tinulung-merchant-access.js";
import {
  merchantReviewSummary,
  listMerchantReviewsForMerchant,
  serializeMerchantReviewForMerchant,
} from "../../../../../lib/tinulung-merchant-reviews.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const merchantId = params.get("merchant_id");
  const { page, limit, offset } = pagination(params);
  try {
    const access = await requireMerchantPermission(
      auth.user, merchantId || null, "reviews.view", { lang },
    );
    if (access.error) return access.error;
    const summary = await merchantReviewSummary(query, access.merchant.id);
    const rows = await listMerchantReviewsForMerchant(query, access.merchant.id, {
      limit,
      offset,
    });
    return ok({
      merchant_id: access.merchant.id,
      role: access.role,
      rating_avg: summary.rating_avg,
      rating_count: summary.rating_count,
      reviews: rows.map(serializeMerchantReviewForMerchant),
      pagination: pageMeta(page, limit, summary.rating_count),
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail(serverErr(lang, "srv.merchant.review_table_missing"), 503, "REVIEW_TABLE_MISSING");
    }
    return dbErrorResponse(err, lang);
  }
}
