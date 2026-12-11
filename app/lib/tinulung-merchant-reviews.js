// Ulasan warung T-Food (Batch F Fase 3, 11 Des 2026, migrasi 041):
// pelanggan memberi bintang 1-5 + komentar untuk warung pada order
// T-Food COMPLETED (satu per order, tidak bisa diubah — pola rating
// driver), warung membalas satu kali (MANAGER+, izin reviews.reply;
// STAFF hanya melihat lewat reviews.view), admin menyembunyikan
// ulasan/balasan melanggar dengan alasan wajib.
//
// Tabel terpisah tinulung_merchant_reviews — rating driver
// (tinulung_ratings + tip) tidak tersentuh; satu order T-Food boleh
// punya rating driver DAN ulasan warung.
//
// Keputusan fase ini:
//   * Ulasan tersembunyi admin tidak tampil ke publik, tidak
//     dihitung rata-rata, dan merchant hanya melihat tanda
//     "disembunyikan admin" TANPA isi/bintang/alasan (serializer
//     merchant mengosongkan isinya di server, bukan disembunyikan
//     di UI saja). Balasan tersembunyi: ulasan tetap tampil,
//     balasan hilang dari publik/merchant (tanda saja di merchant).
//   * Nama pelanggan tersamar: nama depan utuh + inisial kata
//     berikutnya ("Budi Santoso" -> "Budi S."); satu kata utuh.
//     HP/email tidak pernah dikirim ke publik/merchant.
//   * Rata-rata hanya dari ulasan asli tidak tersembunyi; tanpa
//     ulasan = rating_avg null + count 0 (tanpa bintang karangan).
//
// File ini MURNI tanpa impor DB (pola tinulung-merchant-promo.js):
// fungsi DB menerima queryFn wajib dari pemanggil (route: query
// dari tinulung-db.js). Penanda /*mrev:...*/ di SQL dipakai fake
// client scripts/test-merchant-reviews-reports.mjs.

export const MERCHANT_REVIEW_COMMENT_MAX = 1000;
export const MERCHANT_REVIEW_REPLY_MAX = 1000;
export const MERCHANT_REVIEW_REASON_MAX = 500;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isReviewId(value) {
  return UUID_RE.test(String(value ?? ""));
}

function fieldError(key, code = "INVALID_BODY", status = 400) {
  return { error: { key, code, status } };
}

// Nama pelanggan tersamar untuk publik/merchant. Kosong/tidak
// dikenal -> null (UI menampilkan label generik "Pelanggan").
export function maskCustomerName(name) {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const first = words[0].slice(0, 40);
  if (words.length === 1) return first;
  const initials = words
    .slice(1)
    .map((w) => `${w.charAt(0).toUpperCase()}.`)
    .join(" ");
  return `${first} ${initials}`;
}

// Validasi isian ulasan pelanggan { stars, comment? }.
export function validateMerchantReviewInput(input) {
  const stars = Number(input?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return fieldError("srv.merchant.review_stars_invalid", "INVALID_STARS");
  }
  const commentRaw = input?.comment == null ? "" : String(input.comment).trim();
  if (commentRaw.length > MERCHANT_REVIEW_COMMENT_MAX) {
    return fieldError("srv.merchant.review_comment_too_long");
  }
  return { value: { stars, comment: commentRaw || null } };
}

// Validasi balasan warung { reply } — wajib isi, maks 1000.
export function validateMerchantReplyInput(input) {
  const reply = String(input?.reply ?? "").trim();
  if (!reply) {
    return fieldError("srv.merchant.review_reply_required");
  }
  if (reply.length > MERCHANT_REVIEW_REPLY_MAX) {
    return fieldError("srv.merchant.review_reply_too_long");
  }
  return { value: { reply } };
}

// Validasi moderasi admin { target, action, reason? }:
// target review|reply, action hide|show; menyembunyikan WAJIB
// alasan (pola moderasi repo: penolakan/sembunyi wajib alasan).
export function validateReviewModerationInput(input) {
  const target = String(input?.target ?? "").trim().toLowerCase();
  if (!["review", "reply"].includes(target)) {
    return fieldError("srv.merchant.review_moderation_invalid");
  }
  const action = String(input?.action ?? "").trim().toLowerCase();
  if (!["hide", "show"].includes(action)) {
    return fieldError("srv.merchant.review_moderation_invalid");
  }
  const reason = String(input?.reason ?? "").trim();
  if (action === "hide" && !reason) {
    return fieldError(
      "srv.merchant.review_moderation_reason_required",
      "REASON_REQUIRED",
    );
  }
  if (reason.length > MERCHANT_REVIEW_REASON_MAX) {
    return fieldError("srv.merchant.review_moderation_reason_too_long");
  }
  return { value: { target, action, reason: reason || null } };
}

// Kelayakan order untuk diulas warungnya oleh pelanggan ini.
// Mengembalikan { error } siap pakai route, atau { merchantId }.
// Hanya order T-Food (merchant_id terisi) COMPLETED milik pelanggan
// itu sendiri — order orang lain/belum selesai/non-food ditolak.
export function merchantReviewEligibility(order, customerId) {
  if (!order) {
    return fieldError("srv.order.not_found", "NOT_FOUND", 404);
  }
  if (String(order.customer_id ?? "") !== String(customerId ?? "")) {
    return fieldError("srv.merchant.review_only_owner", "FORBIDDEN", 403);
  }
  if (order.status !== "COMPLETED") {
    return fieldError(
      "srv.merchant.review_only_completed",
      "INVALID_STATUS",
      409,
    );
  }
  const merchantId = order.merchant_id ?? null;
  if (!merchantId) {
    return fieldError("srv.merchant.review_not_food", "NOT_FOOD_ORDER", 409);
  }
  return { merchantId };
}

// Ringkasan bintang dari baris ulasan (murni, untuk uji + cadangan
// bila agregat SQL tidak dipakai): tersembunyi TIDAK dihitung.
export function summarizeMerchantReviews(rows) {
  const visible = (Array.isArray(rows) ? rows : []).filter(
    (r) => r && !r.hidden_at,
  );
  if (visible.length === 0) return { rating_avg: null, rating_count: 0 };
  const sum = visible.reduce((s, r) => s + (Number(r.stars) || 0), 0);
  return {
    rating_avg: Math.round((sum / visible.length) * 100) / 100,
    rating_count: visible.length,
  };
}

function isoOrNull(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  return String(value);
}

// Bentuk publik (wizard pelanggan): nama tersamar, tanpa id
// pelanggan/order, balasan warung di bawah ulasan. Baris tersembunyi
// tidak pernah sampai sini (disaring SQL); penjaga di sini juga.
export function serializePublicMerchantReview(row) {
  if (!row || row.hidden_at) return null;
  const replyVisible = Boolean(row.reply) && !row.reply_hidden_at;
  return {
    id: row.id,
    customer_name: maskCustomerName(row.customer_name),
    stars: Number(row.stars),
    comment: row.comment ?? null,
    created_at: isoOrNull(row.created_at),
    reply: replyVisible ? row.reply : null,
    replied_at: replyVisible ? isoOrNull(row.replied_at) : null,
  };
}

// Bentuk portal merchant: sama seperti publik + order_id dan tanda
// moderasi. Ulasan tersembunyi = tanda saja, isi/bintang/balasan
// dikosongkan server. Balasan tersembunyi = reply null + tanda.
export function serializeMerchantReviewForMerchant(row) {
  if (!row) return null;
  if (row.hidden_at) {
    return {
      id: row.id,
      order_id: row.order_id,
      customer_name: null,
      stars: null,
      comment: null,
      created_at: isoOrNull(row.created_at),
      reply: null,
      replied_at: null,
      hidden_by_admin: true,
      reply_hidden_by_admin: false,
    };
  }
  const replyHidden = Boolean(row.reply) && Boolean(row.reply_hidden_at);
  return {
    id: row.id,
    order_id: row.order_id,
    customer_name: maskCustomerName(row.customer_name),
    stars: Number(row.stars),
    comment: row.comment ?? null,
    created_at: isoOrNull(row.created_at),
    reply: row.reply && !replyHidden ? row.reply : null,
    replied_at: row.reply && !replyHidden ? isoOrNull(row.replied_at) : null,
    hidden_by_admin: false,
    reply_hidden_by_admin: replyHidden,
  };
}

// Bentuk admin moderasi: isi lengkap + nama warung/pelanggan +
// status/alasan moderasi (admin memang memeriksa isinya).
export function serializeMerchantReviewForAdmin(row) {
  if (!row) return null;
  return {
    id: row.id,
    order_id: row.order_id,
    merchant_id: row.merchant_id,
    merchant_nama: row.merchant_nama ?? null,
    customer_name: row.customer_name ?? null,
    stars: Number(row.stars),
    comment: row.comment ?? null,
    created_at: isoOrNull(row.created_at),
    reply: row.reply ?? null,
    replied_at: isoOrNull(row.replied_at),
    hidden_at: isoOrNull(row.hidden_at),
    hidden_reason: row.hidden_reason ?? null,
    reply_hidden_at: isoOrNull(row.reply_hidden_at),
    reply_hidden_reason: row.reply_hidden_reason ?? null,
  };
}

const REVIEW_SELECT = `
  SELECT r.*, u.name AS customer_name, m.nama AS merchant_nama
    FROM tinulung_merchant_reviews r
    LEFT JOIN tinulung_users u ON u.id = r.customer_user_id
    LEFT JOIN tinulung_food_merchants m ON m.id = r.merchant_id`;

// Buat ulasan warung untuk satu order. Kelayakan diperiksa dari
// baris order asli; satu per order ditegakkan UNIQUE(order_id) +
// ON CONFLICT DO NOTHING (kirim kedua/bersamaan = 409, bukan dobel).
// Hasil: { review } atau { error: { key, code, status } }.
export async function createMerchantReview(
  queryFn,
  { orderId, customerId, stars, comment },
) {
  if (!isReviewId(orderId)) {
    return fieldError("srv.order.not_found", "NOT_FOUND", 404);
  }
  const { rows: orderRows } = await queryFn(
    `/*mrev:order*/ SELECT id, customer_id, status, merchant_id
       FROM tinulung_orders WHERE id = $1 LIMIT 1`,
    [orderId],
  );
  const eligibility = merchantReviewEligibility(orderRows[0] ?? null, customerId);
  if (eligibility.error) return eligibility;
  const { rows } = await queryFn(
    `/*mrev:create*/ INSERT INTO tinulung_merchant_reviews
       (order_id, merchant_id, customer_user_id, stars, comment)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (order_id) DO NOTHING
     RETURNING *`,
    [orderId, eligibility.merchantId, customerId, stars, comment ?? null],
  );
  if (!rows[0]) {
    return fieldError(
      "srv.merchant.review_duplicate",
      "DUPLICATE_REVIEW",
      409,
    );
  }
  return { review: rows[0] };
}

// Ulasan warung milik satu order (untuk detail Aktivitas pelanggan:
// form tidak muncul dua kali). null = belum diulas.
export async function getMerchantReviewByOrderId(queryFn, orderId) {
  if (!isReviewId(orderId)) return null;
  const { rows } = await queryFn(
    `/*mrev:by-order*/ ${REVIEW_SELECT} WHERE r.order_id = $1 LIMIT 1`,
    [orderId],
  );
  return rows[0] ?? null;
}

// Agregat bintang satu outlet (hanya tidak tersembunyi).
export async function merchantReviewSummary(queryFn, merchantId) {
  if (!isReviewId(merchantId)) return { rating_avg: null, rating_count: 0 };
  const { rows } = await queryFn(
    `/*mrev:summary*/ SELECT AVG(stars)::numeric(3,2) AS rating_avg,
            COUNT(*)::int AS rating_count
       FROM tinulung_merchant_reviews
      WHERE merchant_id = $1 AND hidden_at IS NULL`,
    [merchantId],
  );
  const count = Number(rows[0]?.rating_count) || 0;
  return {
    rating_avg: count > 0 ? Number(rows[0].rating_avg) : null,
    rating_count: count,
  };
}

// Agregat bintang banyak outlet sekaligus (daftar warung wizard).
// Map merchant_id -> { rating_avg, rating_count }; outlet tanpa
// ulasan tidak ada di Map (pemanggil mengisi null/0).
export async function merchantReviewSummariesByMerchantIds(queryFn, merchantIds) {
  const ids = (Array.isArray(merchantIds) ? merchantIds : []).filter(isReviewId);
  const map = new Map();
  if (ids.length === 0) return map;
  const { rows } = await queryFn(
    `/*mrev:summaries*/ SELECT merchant_id,
            AVG(stars)::numeric(3,2) AS rating_avg,
            COUNT(*)::int AS rating_count
       FROM tinulung_merchant_reviews
      WHERE merchant_id = ANY($1::uuid[]) AND hidden_at IS NULL
      GROUP BY merchant_id`,
    [ids],
  );
  for (const row of rows) {
    const count = Number(row.rating_count) || 0;
    map.set(String(row.merchant_id), {
      rating_avg: count > 0 ? Number(row.rating_avg) : null,
      rating_count: count,
    });
  }
  return map;
}

// Daftar ulasan publik satu warung (terbaru dulu, tersembunyi
// disaring SQL). limit/offset dari paginasi route.
export async function listPublicMerchantReviews(
  queryFn,
  merchantId,
  { limit = 20, offset = 0 } = {},
) {
  if (!isReviewId(merchantId)) return [];
  const { rows } = await queryFn(
    `/*mrev:public-list*/ ${REVIEW_SELECT}
      WHERE r.merchant_id = $1 AND r.hidden_at IS NULL
      ORDER BY r.created_at DESC
      LIMIT $2 OFFSET $3`,
    [merchantId, limit, offset],
  );
  return rows;
}

// Daftar ulasan portal merchant satu outlet (termasuk yang
// tersembunyi — serializer mengosongkan isinya, tanda saja).
export async function listMerchantReviewsForMerchant(
  queryFn,
  merchantId,
  { limit = 50, offset = 0 } = {},
) {
  if (!isReviewId(merchantId)) return [];
  const { rows } = await queryFn(
    `/*mrev:merchant-list*/ ${REVIEW_SELECT}
      WHERE r.merchant_id = $1
      ORDER BY r.created_at DESC
      LIMIT $2 OFFSET $3`,
    [merchantId, limit, offset],
  );
  return rows;
}

// Balas ulasan SATU kali. merchantId = outlet terpilih sesi
// (anti-IDOR: ulasan outlet lain = tidak ditemukan). Ulasan
// tersembunyi admin tidak bisa dibalas; balasan kedua ditolak 409
// (UPDATE ... WHERE reply IS NULL menjaga balapan bersamaan).
export async function replyToMerchantReview(
  queryFn,
  { reviewId, merchantId, userId, reply },
) {
  if (!isReviewId(reviewId) || !isReviewId(merchantId)) {
    return fieldError("srv.merchant.review_not_found", "NOT_FOUND", 404);
  }
  const { rows: existing } = await queryFn(
    `/*mrev:reply-find*/ SELECT * FROM tinulung_merchant_reviews
      WHERE id = $1 AND merchant_id = $2 LIMIT 1`,
    [reviewId, merchantId],
  );
  const row = existing[0];
  if (!row) {
    return fieldError("srv.merchant.review_not_found", "NOT_FOUND", 404);
  }
  if (row.hidden_at) {
    return fieldError("srv.merchant.review_hidden", "REVIEW_HIDDEN", 409);
  }
  if (row.reply) {
    return fieldError(
      "srv.merchant.review_reply_duplicate",
      "DUPLICATE_REPLY",
      409,
    );
  }
  const { rows } = await queryFn(
    `/*mrev:reply*/ UPDATE tinulung_merchant_reviews
        SET reply = $3, replied_at = now(), replied_by = $4
      WHERE id = $1 AND merchant_id = $2
        AND reply IS NULL AND hidden_at IS NULL
      RETURNING *`,
    [reviewId, merchantId, reply, userId ?? null],
  );
  if (!rows[0]) {
    return fieldError(
      "srv.merchant.review_reply_duplicate",
      "DUPLICATE_REPLY",
      409,
    );
  }
  return { review: rows[0] };
}

// Daftar moderasi admin. filter: all | visible | hidden (ulasan
// atau balasan tersembunyi). Terbaru dulu, maks limit.
export async function listMerchantReviewsForAdmin(
  queryFn,
  { filter = "all", limit = 100 } = {},
) {
  const where =
    filter === "hidden"
      ? "WHERE r.hidden_at IS NOT NULL OR r.reply_hidden_at IS NOT NULL"
      : filter === "visible"
        ? "WHERE r.hidden_at IS NULL AND r.reply_hidden_at IS NULL"
        : "";
  const { rows } = await queryFn(
    `/*mrev:admin-list*/ ${REVIEW_SELECT}
      ${where}
      ORDER BY r.created_at DESC
      LIMIT $1`,
    [limit],
  );
  return rows;
}

// Moderasi admin: sembunyikan/tampilkan ulasan atau balasan.
// Menyembunyikan wajib alasan (validator); menampilkan membersihkan
// penanda + alasan. Menyembunyikan balasan yang belum ada = 409.
export async function moderateMerchantReview(
  queryFn,
  { reviewId, target, action, reason, adminId },
) {
  if (!isReviewId(reviewId)) {
    return fieldError("srv.merchant.review_not_found", "NOT_FOUND", 404);
  }
  const { rows: existing } = await queryFn(
    `/*mrev:moderate-find*/ SELECT * FROM tinulung_merchant_reviews
      WHERE id = $1 LIMIT 1`,
    [reviewId],
  );
  const row = existing[0];
  if (!row) {
    return fieldError("srv.merchant.review_not_found", "NOT_FOUND", 404);
  }
  if (target === "reply" && !row.reply) {
    return fieldError("srv.merchant.review_no_reply", "NO_REPLY", 409);
  }
  const hide = action === "hide";
  const sql =
    target === "review"
      ? hide
        ? `/*mrev:moderate*/ UPDATE tinulung_merchant_reviews
              SET hidden_at = now(), hidden_by = $2, hidden_reason = $3
            WHERE id = $1 RETURNING *`
        : `/*mrev:moderate*/ UPDATE tinulung_merchant_reviews
              SET hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL
            WHERE id = $1 RETURNING *`
      : hide
        ? `/*mrev:moderate*/ UPDATE tinulung_merchant_reviews
              SET reply_hidden_at = now(), reply_hidden_by = $2,
                  reply_hidden_reason = $3
            WHERE id = $1 AND reply IS NOT NULL RETURNING *`
        : `/*mrev:moderate*/ UPDATE tinulung_merchant_reviews
              SET reply_hidden_at = NULL, reply_hidden_by = NULL,
                  reply_hidden_reason = NULL
            WHERE id = $1 RETURNING *`;
  const params = hide ? [reviewId, adminId ?? null, reason] : [reviewId];
  const { rows } = await queryFn(sql, params);
  if (!rows[0]) {
    return fieldError("srv.merchant.review_not_found", "NOT_FOUND", 404);
  }
  // Nama pelanggan/warung untuk serializer admin (baris UPDATE
  // tidak membawa join) — ambil ulang satu baris.
  const { rows: joined } = await queryFn(
    `/*mrev:by-id*/ ${REVIEW_SELECT} WHERE r.id = $1 LIMIT 1`,
    [reviewId],
  );
  return { review: joined[0] ?? rows[0] };
}
