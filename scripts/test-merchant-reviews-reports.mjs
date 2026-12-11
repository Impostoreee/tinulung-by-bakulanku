// Uji lokal ulasan warung + laporan penjualan merchant (Batch F
// Fase 3) — tanpa DB. Jalankan:
//   node scripts/test-merchant-reviews-reports.mjs
// Fake client meniru tabel tinulung_merchant_reviews + order
// COMPLETED (penanda /*mrev:...*/ dan /*mrep:...*/ di SQL lib).
// Patokan laporan: sebelum diskon 110.000, diskon promo 10.000,
// dibayar 100.000, komisi 10.000, bersih 90.000 (Tunai 1 order
// bersih 27.000; Saldo 2 order bersih 54.000; QRIS 1 order 9.000).
delete process.env.DATABASE_URL;

const reviews = await import("../app/lib/tinulung-merchant-reviews.js");
const reports = await import("../app/lib/tinulung-merchant-reports.js");
const { canMerchant } = await import("../app/lib/tinulung-merchant-access.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

const MERCHANT = "11111111-1111-1111-1111-111111111111";
const MERCHANT2 = "22222222-2222-2222-2222-222222222222";
const CUSTOMER = "33333333-3333-3333-3333-333333333333";
const CUSTOMER2 = "44444444-4444-4444-4444-444444444444";
const ORDER1 = "55555555-5555-5555-5555-555555555555";
const ORDER2 = "66666666-6666-6666-6666-666666666666";
const ORDER3 = "77777777-7777-7777-7777-777777777777";
const ORDER4 = "88888888-8888-8888-8888-888888888888";

// ---------- izin peran ----------
cek("STAFF lihat ulasan", canMerchant("STAFF", "reviews.view"), true);
cek("STAFF tidak bisa balas", canMerchant("STAFF", "reviews.reply"), false);
cek("STAFF tidak bisa laporan", canMerchant("STAFF", "reports.view"), false);
cek("MANAGER balas + laporan",
  [canMerchant("MANAGER", "reviews.reply"), canMerchant("MANAGER", "reports.view")],
  [true, true]);

// ---------- nama tersamar + validasi ----------
cek("nama tersamar", reviews.maskCustomerName("Budi Santoso"), "Budi S.");
cek("nama satu kata", reviews.maskCustomerName("Sari"), "Sari");
cek("nama kosong", reviews.maskCustomerName(""), null);
cek("bintang 0 ditolak", reviews.validateMerchantReviewInput({ stars: 0 }).error?.code, "INVALID_STARS");
cek("balasan kosong ditolak", reviews.validateMerchantReplyInput({ reply: " " }).error?.key,
  "srv.merchant.review_reply_required");
cek("sembunyi tanpa alasan ditolak",
  reviews.validateReviewModerationInput({ target: "review", action: "hide" }).error?.code,
  "REASON_REQUIRED");

// ---------- fake client ulasan ----------
const orders = new Map([
  [ORDER1, { id: ORDER1, customer_id: CUSTOMER, status: "COMPLETED", merchant_id: MERCHANT }],
  [ORDER2, { id: ORDER2, customer_id: CUSTOMER, status: "IN_TRIP", merchant_id: MERCHANT }],
  [ORDER3, { id: ORDER3, customer_id: CUSTOMER, status: "COMPLETED", merchant_id: null }],
  [ORDER4, { id: ORDER4, customer_id: CUSTOMER, status: "COMPLETED", merchant_id: MERCHANT }],
]);
const reviewRows = [];
let seq = 0;
function joined(row) {
  return {
    ...row,
    customer_name: row.customer_user_id === CUSTOMER ? "Budi Santoso" : "Sari Dewi",
    merchant_nama: "Warung Bu Sari",
  };
}
async function fakeQuery(sql, params = []) {
  if (sql.includes("/*mrev:order*/")) {
    const order = orders.get(params[0]);
    return { rows: order ? [order] : [] };
  }
  if (sql.includes("/*mrev:create*/")) {
    if (reviewRows.some((r) => r.order_id === params[0])) return { rows: [] };
    seq += 1;
    const row = {
      id: `99999999-9999-9999-9999-99999999999${seq}`,
      order_id: params[0],
      merchant_id: params[1],
      customer_user_id: params[2],
      stars: params[3],
      comment: params[4],
      reply: null,
      replied_at: null,
      replied_by: null,
      hidden_at: null,
      hidden_by: null,
      hidden_reason: null,
      reply_hidden_at: null,
      reply_hidden_by: null,
      reply_hidden_reason: null,
      created_at: `2026-12-11T0${seq}:00:00+07:00`,
    };
    reviewRows.push(row);
    return { rows: [row] };
  }
  if (sql.includes("/*mrev:by-order*/")) {
    const row = reviewRows.find((r) => r.order_id === params[0]);
    return { rows: row ? [joined(row)] : [] };
  }
  if (sql.includes("/*mrev:by-id*/")) {
    const row = reviewRows.find((r) => r.id === params[0]);
    return { rows: row ? [joined(row)] : [] };
  }
  if (sql.includes("/*mrev:summary*/")) {
    const visible = reviewRows.filter((r) => r.merchant_id === params[0] && !r.hidden_at);
    return {
      rows: [{
        rating_avg: visible.length
          ? Math.round((visible.reduce((s, r) => s + r.stars, 0) / visible.length) * 100) / 100
          : null,
        rating_count: visible.length,
      }],
    };
  }
  if (sql.includes("/*mrev:summaries*/")) {
    const byMerchant = new Map();
    for (const r of reviewRows) {
      if (!params[0].includes(r.merchant_id) || r.hidden_at) continue;
      const list = byMerchant.get(r.merchant_id) || [];
      list.push(r);
      byMerchant.set(r.merchant_id, list);
    }
    return {
      rows: [...byMerchant.entries()].map(([merchant_id, list]) => ({
        merchant_id,
        rating_avg: Math.round((list.reduce((s, r) => s + r.stars, 0) / list.length) * 100) / 100,
        rating_count: list.length,
      })),
    };
  }
  if (sql.includes("/*mrev:public-list*/")) {
    return {
      rows: reviewRows
        .filter((r) => r.merchant_id === params[0] && !r.hidden_at)
        .map(joined),
    };
  }
  if (sql.includes("/*mrev:merchant-list*/")) {
    return { rows: reviewRows.filter((r) => r.merchant_id === params[0]).map(joined) };
  }
  if (sql.includes("/*mrev:reply-find*/")) {
    const row = reviewRows.find((r) => r.id === params[0] && r.merchant_id === params[1]);
    return { rows: row ? [row] : [] };
  }
  if (sql.includes("/*mrev:reply*/")) {
    const row = reviewRows.find(
      (r) => r.id === params[0] && r.merchant_id === params[1] && !r.reply && !r.hidden_at,
    );
    if (!row) return { rows: [] };
    row.reply = params[2];
    row.replied_at = "2026-12-11T12:00:00+07:00";
    row.replied_by = params[3];
    return { rows: [row] };
  }
  if (sql.includes("/*mrev:admin-list*/")) {
    let rows = [...reviewRows];
    if (sql.includes("hidden_at IS NOT NULL OR r.reply_hidden_at IS NOT NULL")) {
      rows = rows.filter((r) => r.hidden_at || r.reply_hidden_at);
    } else if (sql.includes("hidden_at IS NULL AND r.reply_hidden_at IS NULL")) {
      rows = rows.filter((r) => !r.hidden_at && !r.reply_hidden_at);
    }
    return { rows: rows.map(joined) };
  }
  if (sql.includes("/*mrev:moderate-find*/")) {
    const row = reviewRows.find((r) => r.id === params[0]);
    return { rows: row ? [row] : [] };
  }
  if (sql.includes("/*mrev:moderate*/")) {
    const row = reviewRows.find((r) => r.id === params[0]);
    if (!row) return { rows: [] };
    if (sql.includes("SET hidden_at = now()")) {
      row.hidden_at = "2026-12-11T13:00:00+07:00";
      row.hidden_by = params[1];
      row.hidden_reason = params[2];
    } else if (sql.includes("SET hidden_at = NULL")) {
      row.hidden_at = null; row.hidden_by = null; row.hidden_reason = null;
    } else if (sql.includes("SET reply_hidden_at = now()")) {
      if (!row.reply) return { rows: [] };
      row.reply_hidden_at = "2026-12-11T13:00:00+07:00";
      row.reply_hidden_by = params[1];
      row.reply_hidden_reason = params[2];
    } else if (sql.includes("SET reply_hidden_at = NULL")) {
      row.reply_hidden_at = null; row.reply_hidden_by = null; row.reply_hidden_reason = null;
    }
    return { rows: [row] };
  }
  throw new Error(`fake tidak kenal SQL: ${sql.slice(0, 80)}`);
}

// Buat ulasan: sah, lalu kedua ditolak.
const created = await reviews.createMerchantReview(fakeQuery, {
  orderId: ORDER1, customerId: CUSTOMER, stars: 5, comment: "Enak!",
});
cek("ulasan dibuat", [created.error ?? null, created.review?.stars], [null, 5]);
const duplicate = await reviews.createMerchantReview(fakeQuery, {
  orderId: ORDER1, customerId: CUSTOMER, stars: 1, comment: "Ubah",
});
cek("ulasan kedua ditolak", [duplicate.error?.status, duplicate.error?.code], [409, "DUPLICATE_REVIEW"]);
// Hanya order selesai + milik pelanggan itu + T-Food.
cek("order belum selesai ditolak",
  (await reviews.createMerchantReview(fakeQuery, {
    orderId: ORDER2, customerId: CUSTOMER, stars: 5,
  })).error?.code,
  "INVALID_STATUS");
cek("order orang lain ditolak",
  (await reviews.createMerchantReview(fakeQuery, {
    orderId: ORDER4, customerId: CUSTOMER2, stars: 5,
  })).error?.status,
  403);
cek("order non-food ditolak",
  (await reviews.createMerchantReview(fakeQuery, {
    orderId: ORDER3, customerId: CUSTOMER, stars: 5,
  })).error?.code,
  "NOT_FOOD_ORDER");

// Ulasan kedua (order lain) bintang 3 untuk rata-rata.
await reviews.createMerchantReview(fakeQuery, {
  orderId: ORDER4, customerId: CUSTOMER, stars: 3, comment: "Biasa saja",
});
cek("rata-rata 5+3", await reviews.merchantReviewSummary(fakeQuery, MERCHANT),
  { rating_avg: 4, rating_count: 2 });
cek("tanpa ulasan tanpa bintang", await reviews.merchantReviewSummary(fakeQuery, MERCHANT2),
  { rating_avg: null, rating_count: 0 });
cek("ringkasan murni abaikan tersembunyi",
  reviews.summarizeMerchantReviews([
    { stars: 5 }, { stars: 3 }, { stars: 1, hidden_at: "2026-12-11T00:00:00Z" },
  ]),
  { rating_avg: 4, rating_count: 2 });

// Balas sekali; kedua ditolak; outlet lain 404.
const reviewId = created.review.id;
const replied = await reviews.replyToMerchantReview(fakeQuery, {
  reviewId, merchantId: MERCHANT, userId: CUSTOMER2, reply: "Terima kasih!",
});
cek("balasan pertama sah", replied.review?.reply, "Terima kasih!");
cek("balasan kedua ditolak",
  (await reviews.replyToMerchantReview(fakeQuery, {
    reviewId, merchantId: MERCHANT, userId: CUSTOMER2, reply: "Lagi",
  })).error?.code,
  "DUPLICATE_REPLY");
cek("balas ulasan outlet lain 404",
  (await reviews.replyToMerchantReview(fakeQuery, {
    reviewId, merchantId: MERCHANT2, userId: CUSTOMER2, reply: "Halo",
  })).error?.status,
  404);

// Publik: nama tersamar + balasan tampil.
const publicList = (await reviews.listPublicMerchantReviews(fakeQuery, MERCHANT))
  .map(reviews.serializePublicMerchantReview);
cek("publik nama tersamar + balasan",
  [publicList[0].customer_name, publicList[0].reply, publicList.length],
  ["Budi S.", "Terima kasih!", 2]);

// Moderasi balasan: ulasan tetap tampil + tetap dihitung.
await reviews.moderateMerchantReview(fakeQuery, {
  reviewId, target: "reply", action: "hide", reason: "Kata kasar", adminId: CUSTOMER2,
});
const afterReplyHidden = (await reviews.listPublicMerchantReviews(fakeQuery, MERCHANT))
  .map(reviews.serializePublicMerchantReview);
cek("balasan tersembunyi, ulasan tampil",
  [afterReplyHidden.length, afterReplyHidden[0].reply],
  [2, null]);
cek("rata-rata tetap sesudah balasan disembunyikan",
  await reviews.merchantReviewSummary(fakeQuery, MERCHANT),
  { rating_avg: 4, rating_count: 2 });
const merchantViewReplyHidden = reviews.serializeMerchantReviewForMerchant(
  (await reviews.listMerchantReviewsForMerchant(fakeQuery, MERCHANT))[0],
);
cek("merchant lihat tanda balasan disembunyikan",
  [merchantViewReplyHidden.reply, merchantViewReplyHidden.reply_hidden_by_admin],
  [null, true]);

// Moderasi ulasan: keluar dari publik + rata-rata; merchant tanda saja.
await reviews.moderateMerchantReview(fakeQuery, {
  reviewId, target: "review", action: "hide", reason: "Spam", adminId: CUSTOMER2,
});
cek("ulasan tersembunyi keluar rata-rata",
  await reviews.merchantReviewSummary(fakeQuery, MERCHANT),
  { rating_avg: 3, rating_count: 1 });
cek("ulasan tersembunyi tidak tampil publik",
  (await reviews.listPublicMerchantReviews(fakeQuery, MERCHANT)).length, 1);
const merchantViewHidden = reviews.serializeMerchantReviewForMerchant(
  (await reviews.listMerchantReviewsForMerchant(fakeQuery, MERCHANT))[0],
);
cek("merchant hanya tanda disembunyikan tanpa isi",
  [merchantViewHidden.hidden_by_admin, merchantViewHidden.stars, merchantViewHidden.comment],
  [true, null, null]);
cek("ulasan tersembunyi tidak bisa dibalas",
  (await reviews.replyToMerchantReview(fakeQuery, {
    reviewId, merchantId: MERCHANT, userId: CUSTOMER2, reply: "Halo",
  })).error?.code,
  "REVIEW_HIDDEN");
// Tampilkan lagi: kembali dihitung.
await reviews.moderateMerchantReview(fakeQuery, {
  reviewId, target: "review", action: "show", reason: null, adminId: CUSTOMER2,
});
cek("ditampilkan lagi kembali dihitung",
  await reviews.merchantReviewSummary(fakeQuery, MERCHANT),
  { rating_avg: 4, rating_count: 2 });

// ---------- laporan penjualan ----------
function reportOrder(over) {
  return {
    merchant_id: MERCHANT,
    payment_method: "Saldo",
    merchant_food_total: 0,
    merchant_food_total_before_discount: 0,
    merchant_discount_amount: 0,
    merchant_commission_percent: 10,
    merchant_commission_amount: 0,
    merchant_net_amount: 0,
    fare_snapshot: { food_order: { items: [] } },
    completed_at: "2026-12-11T10:00:00+07:00",
    updated_at: "2026-12-11T10:00:00+07:00",
    ...over,
  };
}
const reportRows = [
  // A: Saldo + promo, 11 Des Jakarta.
  reportOrder({
    payment_method: "Saldo",
    merchant_food_total_before_discount: 50000,
    merchant_discount_amount: 8000,
    merchant_food_total: 42000,
    merchant_commission_amount: 4200,
    merchant_net_amount: 37800,
    completed_at: "2026-12-11T10:00:00+07:00",
    fare_snapshot: { food_order: { items: [
      { menu_id: "m1", nama: "Nasi Ayam", harga: 20000, qty: 2, subtotal: 40000 },
      { menu_id: "m2", nama: "Es Teh", harga: 10000, qty: 1, subtotal: 10000 },
    ] } },
  }),
  // B: Tunai tanpa promo, 11 Des 01:00 Jakarta (= 10 Des 18:00 UTC).
  reportOrder({
    payment_method: "Tunai",
    merchant_food_total_before_discount: 30000,
    merchant_discount_amount: 0,
    merchant_food_total: 30000,
    merchant_commission_amount: 3000,
    merchant_net_amount: 27000,
    completed_at: "2026-12-10T18:00:00Z",
    fare_snapshot: { food_order: { items: [
      { menu_id: "m1", nama: "Nasi Ayam", harga: 20000, qty: 1, subtotal: 20000 },
      { menu_id: "m3", nama: "Ayam Goreng", harga: 10000, qty: 1, subtotal: 10000 },
    ] } },
  }),
  // C: Saldo + promo kecil, 5 Des (ujung awal rentang 7 hari).
  reportOrder({
    payment_method: "Saldo",
    merchant_food_total_before_discount: 20000,
    merchant_discount_amount: 2000,
    merchant_food_total: 18000,
    merchant_commission_amount: 1800,
    merchant_net_amount: 16200,
    completed_at: "2026-12-05T23:30:00+07:00",
    fare_snapshot: { food_order: { items: [
      { menu_id: "m2", nama: "Es Teh", harga: 5000, qty: 2, subtotal: 10000 },
    ] } },
  }),
  // D: di luar rentang (4 Des) — tidak dihitung.
  reportOrder({
    payment_method: "Saldo",
    merchant_food_total_before_discount: 99000,
    merchant_discount_amount: 0,
    merchant_food_total: 99000,
    merchant_commission_amount: 9900,
    merchant_net_amount: 89100,
    completed_at: "2026-12-04T12:00:00+07:00",
  }),
  // E: QRIS 10 Des — kelompok other.
  reportOrder({
    payment_method: "QRIS",
    merchant_food_total_before_discount: 10000,
    merchant_discount_amount: 0,
    merchant_food_total: 10000,
    merchant_commission_amount: 1000,
    merchant_net_amount: 9000,
    completed_at: "2026-12-10T12:00:00+07:00",
    fare_snapshot: { food_order: { items: [
      { menu_id: "m3", nama: "Ayam Goreng", harga: 10000, qty: 1, subtotal: 10000 },
    ] } },
  }),
];

const now = new Date("2026-12-11T12:00:00+07:00");
cek("rentang 7 hari Jakarta", reports.merchantReportRange("7d", now),
  { range: "7d", days: 7, start_date: "2026-12-05", end_date: "2026-12-11" });
cek("rentang hari ini Jakarta (00:30 WIB = 17:30 UTC kemarin)",
  reports.merchantReportRange("today", new Date("2026-12-10T17:30:00Z")),
  { range: "today", days: 1, start_date: "2026-12-11", end_date: "2026-12-11" });
cek("rentang tidak valid", reports.merchantReportRange("90d", now), null);

async function fakeReportQuery(sql) {
  if (sql.includes("/*mrep:orders*/")) return { rows: reportRows };
  throw new Error(`fake laporan tidak kenal SQL: ${sql.slice(0, 80)}`);
}
const report = await reports.buildMerchantReport(fakeReportQuery, MERCHANT, {
  range: "7d", now,
});
cek("ringkasan laporan", report.summary, {
  orders: 4,
  food_total_before_discount: 110000,
  discount_amount: 10000,
  food_total: 100000,
  commission_amount: 10000,
  net_amount: 90000,
});
cek("bersih = dibayar - komisi",
  report.summary.food_total - report.summary.commission_amount,
  report.summary.net_amount);
cek("Tunai vs Saldo vs QRIS",
  [
    [report.by_payment.cash.orders, report.by_payment.cash.net_amount],
    [report.by_payment.balance.orders, report.by_payment.balance.net_amount],
    [report.by_payment.other.orders, report.by_payment.other.net_amount],
  ],
  [[1, 27000], [2, 54000], [1, 9000]]);
cek("per hari 7 baris, 11 Des gabungan A+B",
  [
    report.daily.length,
    report.daily.find((d) => d.date === "2026-12-11")?.orders,
    report.daily.find((d) => d.date === "2026-12-11")?.net_amount,
    report.daily.find((d) => d.date === "2026-12-05")?.net_amount,
    report.daily.find((d) => d.date === "2026-12-06")?.orders,
  ],
  [7, 2, 64800, 16200, 0]);
cek("menu terlaris dari snapshot",
  report.top_items.map((i) => [i.nama, i.qty, i.subtotal]),
  [["Nasi Ayam", 3, 60000], ["Es Teh", 3, 20000], ["Ayam Goreng", 2, 20000]]);

// Rentang hari ini: hanya A+B (B 01:00 Jakarta tetap hari ini).
const todayReport = await reports.buildMerchantReport(fakeReportQuery, MERCHANT, {
  range: "today", now,
});
cek("laporan hari ini",
  [todayReport.summary.orders, todayReport.summary.net_amount, todayReport.daily.length],
  [2, 64800, 1]);

const csv = reports.merchantReportToCsv(report, "id");
cek("CSV memuat angka ringkasan + menu",
  [csv.includes("110000"), csv.includes("10000"), csv.includes("90000"), csv.includes("Nasi Ayam")],
  [true, true, true, true]);

console.log(gagal === 0 ? "\nSEMUA UJI LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
