// Ulasan warung T-Food sisi pelanggan (Batch F Fase 3, migrasi 041).
// POST /api/tinulung/food/reviews { order_id, stars, comment? }
//      Pelanggan pemilik order T-Food COMPLETED; satu ulasan per
//      order, tidak bisa diubah (kedua = 409 DUPLICATE_REVIEW).
//      Terpisah dari POST /ratings (rating driver + tip).
// GET  /api/tinulung/food/reviews?merchant_id=&page=&limit=
//      Publik: rata-rata bintang + jumlah + daftar ulasan asli
//      tidak tersembunyi (nama tersamar, balasan warung di bawahnya).
//      Tanpa ulasan: rating_avg null, rating_count 0, reviews [].
// GET  /api/tinulung/food/reviews?order_id=
//      Pelanggan pemilik order: ulasan warung order itu (atau null)
//      supaya form di Aktivitas tidak muncul dua kali.
import {
  ok,
  fail,
  readJson,
  pagination,
  pageMeta,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer, getCustomer } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../lib/tinulung-gateway.js";
import {
  validateMerchantReviewInput,
  createMerchantReview,
  getMerchantReviewByOrderId,
  merchantReviewSummary,
  listPublicMerchantReviews,
  serializePublicMerchantReview,
  isReviewId,
} from "../../../../lib/tinulung-merchant-reviews.js";

function reviewError(lang, err) {
  if (isMissingTableError(err)) {
    return fail(
      serverErr(lang, "srv.merchant.review_table_missing"),
      503,
      "REVIEW_TABLE_MISSING",
    );
  }
  return dbErrorResponse(err, lang);
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const check = validateMerchantReviewInput(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  try {
    const result = await createMerchantReview(query, {
      orderId: String(body.order_id ?? "").trim(),
      customerId: auth.user.id,
      stars: check.value.stars,
      comment: check.value.comment,
    });
    if (result.error) {
      return fail(
        serverErr(lang, result.error.key),
        result.error.status,
        result.error.code,
      );
    }
    const r = result.review;
    return ok(
      {
        review: {
          id: r.id,
          order_id: r.order_id,
          merchant_id: r.merchant_id,
          stars: Number(r.stars),
          comment: r.comment ?? null,
          created_at: r.created_at,
        },
      },
      201,
    );
  } catch (err) {
    if (err.code === "23505") {
      return fail(serverErr(lang, "srv.merchant.review_duplicate"), 409, "DUPLICATE_REVIEW");
    }
    return reviewError(lang, err);
  }
}

export async function GET(request) {
  const lang = await getServerLang();
  const params = new URL(request.url).searchParams;
  const merchantId = params.get("merchant_id");
  const orderId = params.get("order_id");
  try {
    if (orderId) {
      const customer = await getCustomer(request);
      if (!customer) {
        const auth = await requireCustomer(request);
        if (auth.error) return auth.error;
      }
      const customerId = customer?.id;
      const { rows } = await query(
        "SELECT id, customer_id FROM tinulung_orders WHERE id = $1 LIMIT 1",
        [orderId],
      );
      const order = rows[0];
      if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
      if (String(order.customer_id) !== String(customerId)) {
        return fail(serverErr(lang, "srv.merchant.review_only_owner"), 403, "FORBIDDEN");
      }
      const review = await getMerchantReviewByOrderId(query, orderId);
      return ok({
        order_id: orderId,
        review: review
          ? {
              id: review.id,
              merchant_id: review.merchant_id,
              merchant_nama: review.merchant_nama ?? null,
              stars: review.hidden_at ? null : Number(review.stars),
              comment: review.hidden_at ? null : (review.comment ?? null),
              created_at: review.created_at,
              reply:
                review.reply && !review.hidden_at && !review.reply_hidden_at
                  ? review.reply
                  : null,
              replied_at:
                review.reply && !review.hidden_at && !review.reply_hidden_at
                  ? review.replied_at
                  : null,
              hidden_by_admin: Boolean(review.hidden_at),
            }
          : null,
      });
    }
    if (!merchantId || !isReviewId(merchantId)) {
      return fail(serverErr(lang, "srv.merchant.not_found"), 404, "NOT_FOUND");
    }
    const { page, limit, offset } = pagination(params);
    const summary = await merchantReviewSummary(query, merchantId);
    const rows = await listPublicMerchantReviews(query, merchantId, { limit, offset });
    return ok({
      merchant_id: merchantId,
      rating_avg: summary.rating_avg,
      rating_count: summary.rating_count,
      reviews: rows.map(serializePublicMerchantReview).filter(Boolean),
      pagination: pageMeta(page, limit, summary.rating_count),
    });
  } catch (err) {
    return reviewError(lang, err);
  }
}
