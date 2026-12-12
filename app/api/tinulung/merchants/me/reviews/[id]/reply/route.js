// POST /api/tinulung/merchants/me/reviews/[id]/reply — balas ulasan
// warung SATU kali (Batch F Fase 3, MANAGER+ lewat izin
// reviews.reply; STAFF 403). Body { merchant_id?, reply }.
// merchant_id = outlet terpilih; kosong = outlet pertama sesi.
// Anti-IDOR: ulasan outlet lain -> 404. Balasan kedua -> 409
// DUPLICATE_REPLY; ulasan tersembunyi admin tidak bisa dibalas.
// Outlet SUSPENDED ditolak 403 (hanya lihat).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../../../../lib/tinulung-gateway.js";
import { requireMerchantPermission } from "../../../../../../../lib/tinulung-merchant-access.js";
import {
  validateMerchantReplyInput,
  replyToMerchantReview,
  serializeMerchantReviewForMerchant,
} from "../../../../../../../lib/tinulung-merchant-reviews.js";

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const check = validateMerchantReplyInput(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  try {
    const access = await requireMerchantPermission(
      auth.user,
      String(body.merchant_id ?? "").trim() || null,
      "reviews.reply",
      { lang },
    );
    if (access.error) return access.error;
    // Outlet SUSPENDED hanya lihat (bug sisa C, pola promo/menu):
    // balas ulasan ditolak 403, GET ulasan tetap boleh.
    if (access.merchant.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    const { id } = await params;
    const result = await replyToMerchantReview(query, {
      reviewId: id,
      merchantId: access.merchant.id,
      userId: auth.user.id,
      reply: check.value.reply,
    });
    if (result.error) {
      return fail(
        serverErr(lang, result.error.key),
        result.error.status,
        result.error.code,
      );
    }
    return ok({
      review: serializeMerchantReviewForMerchant({
        ...result.review,
        customer_name: null,
      }),
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail(serverErr(lang, "srv.merchant.review_table_missing"), 503, "REVIEW_TABLE_MISSING");
    }
    return dbErrorResponse(err, lang);
  }
}
