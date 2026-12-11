// Admin — moderasi ulasan warung T-Food (Batch F Fase 3, migrasi 041).
// GET   /api/tinulung/admin/merchant-reviews?filter=all|visible|hidden
//       Daftar ulasan warung terbaru dulu (maks 100) + nama warung/
//       pelanggan + status moderasi. Halaman: /admin/merchant-reviews.
// PATCH /api/tinulung/admin/merchant-reviews
//       { id, target: "review"|"reply", action: "hide"|"show", reason? }
//       Menyembunyikan WAJIB alasan. Tersembunyi tidak tampil ke
//       publik/merchant (merchant tanda saja) dan keluar dari
//       rata-rata bintang; menampilkan membersihkan penandanya.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../lib/tinulung-gateway.js";
import {
  validateReviewModerationInput,
  listMerchantReviewsForAdmin,
  moderateMerchantReview,
  serializeMerchantReviewForAdmin,
} from "../../../../lib/tinulung-merchant-reviews.js";

function reviewError(lang, err) {
  if (isMissingTableError(err)) {
    return fail(serverErr(lang, "srv.merchant.review_table_missing"), 503, "REVIEW_TABLE_MISSING");
  }
  return dbErrorResponse(err, lang);
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const filter = String(
    new URL(request.url).searchParams.get("filter") || "all",
  ).trim().toLowerCase();
  try {
    const rows = await listMerchantReviewsForAdmin(query, {
      filter: ["all", "visible", "hidden"].includes(filter) ? filter : "all",
      limit: 100,
    });
    return ok({ reviews: rows.map(serializeMerchantReviewForAdmin) });
  } catch (err) {
    return reviewError(lang, err);
  }
}

export async function PATCH(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const check = validateReviewModerationInput(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  try {
    const result = await moderateMerchantReview(query, {
      reviewId: String(body.id ?? "").trim(),
      target: check.value.target,
      action: check.value.action,
      reason: check.value.reason,
      adminId: auth.user?.id ?? null,
    });
    if (result.error) {
      return fail(
        serverErr(lang, result.error.key),
        result.error.status,
        result.error.code,
      );
    }
    return ok({ review: serializeMerchantReviewForAdmin(result.review) });
  } catch (err) {
    return reviewError(lang, err);
  }
}
