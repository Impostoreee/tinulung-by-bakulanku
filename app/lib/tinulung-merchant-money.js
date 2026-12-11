// Uang merchant T-Food (Batch D, 11 Des 2026) — fungsi MURNI, tanpa DB,
// supaya bisa diuji lokal (scripts/test-merchant-money.mjs) dan dipakai
// bersama orders route (snapshot saat order dibuat) + settleOrderPayment
// di tinulung-helpers.js (pembagian saat COMPLETED).
//
// Keputusan Andrea: komisi merchant 10% dari total harga makanan
// (tinulung_food_merchants.commission_percent per merchant, bawaan 10,
// migrasi 034). Voucher ongkir ditanggung Tinulung dan TIDAK mengubah
// dasar komisi merchant. Promo mandiri warung (Batch F Fase 2,
// migrasi 040) ditanggung WARUNG: merchant_food_total adalah total
// DIBAYAR pelanggan SETELAH diskon warung, dan komisi dihitung dari
// angka sesudah diskon itu (patokan: 50.000 - diskon 8.000 = 42.000;
// komisi 4.200; bersih 37.800). Total sebelum diskon + diskonnya
// disimpan terpisah (merchant_food_total_before_discount +
// merchant_discount_amount) untuk statement.
// Komisi TIDAK PERNAH ditampilkan ke pelanggan (serializeOrder hanya
// mengirim merchant_nama/items/total/note di food_order publik).
//
// Patokan wajib: makanan 50.000 + ongkir 12.000 + jasa 2.000 = 64.000;
// merchant bersih 45.000; driver 11.400 (95% ongkir); Tinulung 7.600
// (komisi merchant 5.000 + komisi ongkir 600 + jasa 2.000).
import { splitDriverShare } from "./tinulung-fare.js";

// Persen komisi bawaan bila baris merchant/order lama tidak punya angka
// (sama dengan DEFAULT commission_percent migrasi 034).
export const DEFAULT_MERCHANT_COMMISSION_PERCENT = 10;

function pctValid(pct) {
  const n = Number(pct);
  return Number.isFinite(n) && n >= 0 && n <= 100
    ? n
    : DEFAULT_MERCHANT_COMMISSION_PERCENT;
}

// Snapshot uang merchant dari total makanan + persen komisi merchant.
//   commissionAmount = Math.round(foodTotal * pct / 100)
//   netAmount        = foodTotal - commissionAmount
// Disimpan saat order dibuat (kolom orders merchant_* migrasi 037 +
// fare_snapshot.food_order) supaya perubahan commission_percent merchant
// sesudahnya tidak mengubah hak order yang sudah berjalan.
export function merchantMoneySnapshot({ foodTotal, commissionPercent } = {}) {
  const total = Math.max(0, Math.round(Number(foodTotal) || 0));
  const pct = pctValid(commissionPercent);
  const commissionAmount = Math.round((total * pct) / 100);
  return {
    foodTotal: total,
    commissionPercent: pct,
    commissionAmount,
    netAmount: total - commissionAmount,
  };
}

// Pembagian settle satu order T-Food saat COMPLETED (Saldo & Tunai
// memakai komponen yang sama; yang berbeda hanya entri ledger-nya —
// lihat settleOrderPayment di tinulung-helpers.js).
//   foodTotal           total harga makanan (dasar komisi merchant)
//   commissionPct       persen komisi merchant (snapshot order)
//   fullFare            ongkir PENUH sebelum voucher (snapshot.total)
//   totalFare           yang dibayar pelanggan (total_fare: ongkir
//                       setelah voucher + jasa + makanan)
//   appFee              biaya jasa aplikasi (100% Tinulung)
//   driverCommissionPct persen komisi ongkir driver (per layanan)
// Rumus driver memakai splitDriverShare yang sudah ada (jangan
// duplikasi): driverShare = (100-pct)% x ongkir penuh. platformShare
// dari splitDriverShare TIDAK dipakai apa adanya di sini karena totalFare
// T-Food mengandung uang makanan — bagian perjalanan Tinulung dihitung
// ulang dari totalFare tanpa makanan:
//   ridePlatformNet = (totalFare - foodTotal) - driverShare
//   rideCommission  = ridePlatformNet - appFee  (BISA NEGATIF bila
//                     voucher ongkir lebih besar dari bagian Tinulung;
//                     itu subsidi voucher yang disetujui Andrea)
// Identitas yang selalu berlaku (Saldo): driverShare + merchantNet +
// merchantCommission + rideCommission + appFee = totalFare.
// Tunai: driver menalangi merchantNet ke warung dan memegang tunai
// pelanggan; potongan ke DRIVER_PAYABLE = merchantCommission +
// rideCommission + appFee (patokan: 5.000 + 600 + 2.000 = 7.600;
// driver pegang 64.000 - 45.000 = 19.000, bersih 19.000 - 7.600 =
// 11.400). Saldo DRIVER_PAYABLE boleh minus sesudahnya (utang komisi
// driver ke Tinulung — belum ada pola penagihan tunai lain; dicatat
// apa adanya, tidak ditahan/dipotong diam-diam di tempat lain).
export function splitFoodOrderMoney({
  foodTotal,
  commissionPct,
  fullFare,
  totalFare,
  appFee,
  driverCommissionPct,
} = {}) {
  const merchant = merchantMoneySnapshot({
    foodTotal,
    commissionPercent: commissionPct,
  });
  const total = Math.max(0, Math.round(Number(totalFare) || 0));
  const fee = Math.max(0, Math.round(Number(appFee) || 0));
  const { driverShare } = splitDriverShare({
    fullFare,
    // totalFare hanya memengaruhi platformShare splitDriverShare, yang
    // sengaja tidak dipakai di sini (lihat ridePlatformNet di bawah).
    totalFare: total,
    commissionPct: driverCommissionPct,
  });
  const ridePlatformNet = total - merchant.foodTotal - driverShare;
  const rideCommission = ridePlatformNet - fee;
  return {
    foodTotal: merchant.foodTotal,
    merchantCommissionPercent: merchant.commissionPercent,
    merchantCommission: merchant.commissionAmount,
    merchantNet: merchant.netAmount,
    driverShare,
    ridePlatformNet,
    rideCommission,
    appFee: fee,
    totalFare: total,
    // Potongan Tunai ke DRIVER_PAYABLE (merchant tidak dikredit —
    // sudah ditalangi driver di warung).
    cashDeductions: merchant.commissionAmount + rideCommission + fee,
    // Jumlah kredit bersih Saldo; harus = totalFare (diuji di skrip uji).
    saldoCreditsTotal:
      driverShare +
      merchant.netAmount +
      merchant.commissionAmount +
      rideCommission +
      fee,
  };
}

// Snapshot uang merchant sebuah order untuk settle: kolom orders
// merchant_* (migrasi 037 + promo 040, ditulis orders route) adalah
// sumber utama. foodTotal di sini SELALU total dibayar sesudah
// diskon warung; foodTotalBeforeDiscount + discountAmount +
// promoId menyertainya untuk statement/laporan (order lama tanpa
// kolom 040: sebelum = foodTotal, diskon 0, promoId null; snapshot
// fare_snapshot.food_order.merchant_promo jadi cadangan).
// Order T-Food LAMA (dibuat sebelum Batch D, kolom kosong) diturunkan
// dari fare_snapshot.food_order: total makanan + commission_percent
// snapshot bila ada, selain itu persen bawaan 10 — komisi/bersih
// dihitung ulang dengan rumus yang sama. Order non-food (tanpa
// merchant_id dan tanpa food_order) -> null.
export function orderMerchantMoney(order) {
  if (!order) return null;
  let snap = order.fare_snapshot ?? null;
  if (typeof snap === "string") {
    try {
      snap = JSON.parse(snap);
    } catch {
      snap = null;
    }
  }
  const foodOrder = snap?.food_order ?? null;
  const isFood = Boolean(order.merchant_id || foodOrder);
  if (!isFood) return null;
  const merchantId = order.merchant_id ?? foodOrder?.merchant_id ?? null;
  if (order.merchant_food_total != null) {
    // Kolom snapshot Batch D: pakai apa adanya (audit), jangan hitung
    // ulang dari persen merchant yang mungkin sudah berubah.
    const foodTotal = Math.max(0, Math.round(Number(order.merchant_food_total) || 0));
    const commissionAmount =
      order.merchant_commission_amount != null
        ? Math.round(Number(order.merchant_commission_amount) || 0)
        : merchantMoneySnapshot({
            foodTotal,
            commissionPercent: order.merchant_commission_percent,
          }).commissionAmount;
    const netAmount =
      order.merchant_net_amount != null
        ? Math.round(Number(order.merchant_net_amount) || 0)
        : foodTotal - commissionAmount;
    const discountAmount =
      order.merchant_discount_amount != null
        ? Math.max(0, Math.round(Number(order.merchant_discount_amount) || 0))
        : Math.max(
            0,
            Math.round(Number(foodOrder?.merchant_promo?.discount_amount) || 0),
          );
    const foodTotalBeforeDiscount =
      order.merchant_food_total_before_discount != null
        ? Math.max(
            0,
            Math.round(Number(order.merchant_food_total_before_discount) || 0),
          )
        : foodTotal + discountAmount;
    return {
      merchantId,
      foodTotal,
      foodTotalBeforeDiscount,
      discountAmount,
      promoId: order.merchant_promo_id ?? foodOrder?.merchant_promo?.id ?? null,
      commissionPercent: pctValid(order.merchant_commission_percent),
      commissionAmount,
      netAmount,
    };
  }
  const derived = merchantMoneySnapshot({
    foodTotal: foodOrder?.total,
    commissionPercent: foodOrder?.commission_percent,
  });
  const discountAmount = Math.max(
    0,
    Math.round(Number(foodOrder?.merchant_promo?.discount_amount) || 0),
  );
  return {
    merchantId,
    ...derived,
    foodTotalBeforeDiscount:
      foodOrder?.total_before_discount != null
        ? Math.max(0, Math.round(Number(foodOrder.total_before_discount) || 0))
        : derived.foodTotal + discountAmount,
    discountAmount,
    promoId: foodOrder?.merchant_promo?.id ?? null,
  };
}
