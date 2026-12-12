// Saldo driver Tinulung — DUA kantong (keputusan Andrea 11 Des 2026
// 23:15, dikoreksi 23:16 WIB; menggantikan usul 3 kantong):
//   1. DOMPET  = DRIVER_PAYABLE:<driver_id> (ledger existing): top up
//      masuk sana, penghasilan masuk sana, penarikan dari sana.
//   2. BONUS   = DRIVER_BONUS:<driver_id>: promo 50 driver pertama
//      Rp25.000, TIDAK bisa ditarik — hanya untuk menutup potongan.
// Ledger generik (account text bebas, migrasi 001) — TANPA migrasi.
// Modul ini MURNI (tanpa DB) supaya logika uangnya bisa diuji lokal
// (scripts/test-driver-balance.mjs); entri ledger-nya ditulis
// tinulung-helpers.js + route terkait.
//
// Aturan:
//   - Syarat ambil order (semua metode bayar): dompet + bonus >=
//     total potongan ke Tinulung order itu (commissionDueForOrder).
//   - Potongan hanya benar-benar diambil saat order Tunai COMPLETED,
//     bonus dulu baru dompet; sisa kurang mendebit dompet sampai
//     minus (utang) — penyelesaian order tidak pernah gagal karenanya.
//     Order Saldo/QRIS TIDAK dipotong dari saldo (sudah/akan dibagi
//     dari uang pelanggan; jangan dobel).
//   - Tarik saldo hanya dari dompet (bonus tidak ikut), min Rp25.000.
//   - RESERVE payout (klaster D, 12 Des 2026): permintaan tarik
//     berstatus REQUESTED MENAHAN jumlahnya. Saldo efektif dompet =
//     dompet - total REQUESTED; gerbang accept, tawaran, dan batas
//     tarik berikutnya memakai saldo efektif (+ bonus untuk gerbang).
//     Bonus tidak pernah ikut reserve. Potongan Tunai saat selesai
//     tetap dipotong penuh bonus-dulu-baru-dompet walau melebihi saldo
//     efektif (dompet boleh minus seperti perilaku existing) — baris
//     REQUESTED tidak disentuh, jadi reserve tetap utuh untuk dibayar
//     admin; debit PAID diambil dari reserve itu (saldo efektif tidak
//     berubah oleh PAID: dompet dan reserve sama-sama berkurang).
import { splitDriverShare, orderFullFare } from "./tinulung-fare.js";
import { splitFoodOrderMoney, orderMerchantMoney } from "./tinulung-merchant-money.js";
import { parseRupiahAmount } from "./tinulung-rupiah-amount.js";

export const DRIVER_PROMO_AMOUNT = 25000;
export const DRIVER_PROMO_QUOTA = 50;
export const DRIVER_TOPUP_MIN = 10000;
// Batas wajar top up sekali jalan (selaras batas top-up manual admin).
export const DRIVER_TOPUP_MAX = 10000000;
export const DRIVER_PAYOUT_MIN = 25000;

export function driverWalletAccount(driverId) {
  return `DRIVER_PAYABLE:${driverId}`;
}
export function driverBonusAccount(driverId) {
  return `DRIVER_BONUS:${driverId}`;
}
export function driverPromoKey(driverId) {
  return `promo-first50:${driverId}`;
}

function intRp(value) {
  const n = Math.round(Number(value) || 0);
  return Number.isFinite(n) ? n : 0;
}

// Total potongan ke Tinulung untuk SATU order (dasar gerbang accept +
// jumlah yang dipotong saat Tunai selesai). Rumus bagi hasil existing
// TIDAK diubah:
//   - Non-food: tarif penuh sebelum voucher - bagian driver
//     (splitDriverShare). Patokan Andrea: T-Bike tarif penuh 16.250 ->
//     bagian driver 15.438 -> potongan 812. Biaya jasa aplikasi order
//     Tunai non-food TIDAK ikut potongan ini (sebelumnya memang tidak
//     pernah ditagih ke driver Tunai; yang kini ditagih hanya
//     potongan tarifnya).
//   - T-Food: potongan Batch D apa adanya = komisi merchant + komisi
//     ongkir + biaya jasa (splitFoodOrderMoney.cashDeductions, dengan
//     snapshot kolom merchant_* menang atas hitung ulang — sama
//     seperti settle lama). Patokan: 5.000 + 600 + 2.000 = 7.600.
// Bisa NEGATIF (voucher ongkir besar pada T-Food: Tinulung menanggung
// subsidi) — gerbang memperlakukannya sebagai 0, penyelesaian Tunai
// mengkredit selisihnya ke dompet driver (perilaku Batch D lama).
// appFee diteruskan pemanggil (orderAppFee di tinulung-helpers.js)
// supaya modul ini tidak mengimpor helper ber-DB.
export function commissionDueForOrder(order, { commissionPct, appFee = 0 } = {}) {
  const total = intRp(order?.total_fare);
  // Snapshot uang final saat order dibuat (audit kritis 13): persen,
  // bagian driver, dan potongan tidak berubah oleh tarif admin baru.
  let snap = order?.fare_snapshot ?? null;
  if (typeof snap === "string") { try { snap = JSON.parse(snap); } catch { snap = null; } }
  const money = snap?.money;
  if (money && Number.isFinite(Number(money.commission_due)) && Number.isFinite(Number(money.driver_share))) {
    return {
      amount: intRp(money.commission_due),
      driverShare: intRp(money.driver_share),
      rideCommission: intRp(money.ride_commission ?? money.commission_due),
      merchantCommission: intRp(money.merchant_commission),
      merchantNet: money.merchant_net ?? null,
      merchantId: money.merchant_id ?? null,
      appFee: intRp(money.app_fee ?? appFee),
      isFood: Boolean(money.is_food),
      commissionPct: Number(money.commission_percent),
    };
  }
  const fullFare = orderFullFare(order);
  const merchantMoney = orderMerchantMoney(order);
  if (merchantMoney) {
    let food = splitFoodOrderMoney({
      foodTotal: merchantMoney.foodTotal,
      commissionPct: merchantMoney.commissionPercent,
      fullFare,
      totalFare: total,
      appFee,
      driverCommissionPct: commissionPct,
    });
    if (order.merchant_food_total != null) {
      food = {
        ...food,
        merchantCommission: merchantMoney.commissionAmount,
        merchantNet: merchantMoney.netAmount,
        cashDeductions:
          merchantMoney.commissionAmount + food.rideCommission + food.appFee,
      };
    }
    return {
      amount: food.cashDeductions,
      driverShare: food.driverShare,
      rideCommission: food.rideCommission,
      merchantCommission: food.merchantCommission,
      merchantNet: food.merchantNet,
      merchantId: merchantMoney.merchantId,
      appFee: food.appFee,
      isFood: true,
    };
  }
  const { driverShare, platformShare } = splitDriverShare({
    fullFare,
    totalFare: total,
    commissionPct,
  });
  // Audit kritis 1: voucher ditanggung Tinulung. Potongan = tunai
  // diterima driver (total_fare) - bagian driver tarif penuh, bisa
  // negatif (subsidi dikredit ke dompet). Contoh 16.250 voucher
  // 5.000 jasa 2.000: tunai 13.250, bagian 15.438, potongan -2.188,
  // bersih driver persis 15.438 = pendapatan tampil.
  return {
    amount: platformShare,
    driverShare,
    rideCommission: platformShare,
    merchantCommission: 0,
    merchantNet: null,
    merchantId: null,
    appFee: intRp(appFee),
    isFood: false,
  };
}

// Reserve payout = total permintaan REQUESTED (selalu >= 0).
export function payoutReserveAmount(value = 0) {
  return Math.max(0, intRp(value));
}

// Saldo efektif dompet: yang benar-benar bisa dipakai untuk potongan
// order / tarik berikutnya. Bisa negatif bila potongan Tunai selesai
// melebihi saldo efektif (utang) sementara reserve tetap tertahan.
export function effectiveWalletBalance({ wallet = 0, payoutReserve = 0 } = {}) {
  return intRp(wallet) - payoutReserveAmount(payoutReserve);
}

// Gerbang ambil order: saldo EFEKTIF dompet (dompet - reserve payout)
// + bonus harus menutup potongan. required negatif (subsidi voucher)
// = 0, selalu boleh. wallet di hasil = dompet mentah (ledger);
// effective_wallet yang dipakai gerbang.
export function driverBalanceGate({ wallet = 0, bonus = 0, required = 0, payoutReserve = 0 } = {}) {
  const w = intRp(wallet);
  const b = intRp(bonus);
  const reserve = payoutReserveAmount(payoutReserve);
  const effectiveWallet = w - reserve;
  const req = Math.max(0, intRp(required));
  const available = effectiveWallet + b;
  return {
    required: req,
    wallet: w,
    bonus: b,
    payout_reserve: reserve,
    effective_wallet: effectiveWallet,
    available,
    can_accept: available >= req,
    shortfall: Math.max(0, req - available),
  };
}

// Rencana potongan Tunai saat COMPLETED: bonus dulu, sisanya dompet
// (dompet boleh minus = utang; order tidak gagal). Reserve payout
// TIDAK membatasi rencana ini dan tidak ikut terpotong: bila potongan
// melebihi saldo efektif, dompet mentah boleh turun di bawah reserve
// (bahkan minus), tetapi permintaan REQUESTED tetap utuh untuk
// dibayar admin dari reserve-nya. amount <= 0:
// tidak ada potongan bonus; amount negatif dikredit ke dompet
// (from_wallet negatif = kredit subsidi voucher ke driver).
export function planCashCommission({ amount = 0, bonus = 0 } = {}) {
  const amt = intRp(amount);
  if (amt <= 0) return { amount: amt, from_bonus: 0, from_wallet: amt };
  const fromBonus = Math.min(Math.max(0, intRp(bonus)), amt);
  return { amount: amt, from_bonus: fromBonus, from_wallet: amt - fromBonus };
}

// Yang bisa ditarik berikutnya = saldo efektif dompet saja; bonus
// TIDAK PERNAH ikut, dan jumlah yang sudah tertahan permintaan
// REQUESTED tidak bisa ditarik/dipakai dua kali.
export function withdrawableBalance({ wallet = 0, payoutReserve = 0 } = {}) {
  return effectiveWalletBalance({ wallet, payoutReserve });
}

// Keputusan permintaan tarik baru (dipakai POST /drivers/me/payouts
// di dalam transaksi berkunci saldo driver; satu REQUESTED aktif per
// driver juga ditegakkan unique index parsial migrasi 047).
// Urutan: permintaan aktif menang atas cek saldo supaya driver tahu
// harus menunggu, bukan mengira saldonya kurang.
export function validatePayoutRequest({ amount, wallet = 0, payoutReserve = 0, hasActiveRequest = false } = {}) {
  // Parsing ketat bersama UI: "25.000" sah; "1e5"/"-50000"/"10000.5"
  // ditolak apa adanya, tidak diubah diam-diam (Number() lama
  // menerima "1e5" sebagai 100000).
  const parsed = parseRupiahAmount(amount, { min: DRIVER_PAYOUT_MIN });
  if (!parsed.ok) {
    return { ok: false, code: "INVALID_AMOUNT", reason: parsed.code, min: DRIVER_PAYOUT_MIN };
  }
  const amt = parsed.amount;
  const reserve = payoutReserveAmount(payoutReserve);
  const effectiveWallet = effectiveWalletBalance({ wallet, payoutReserve: reserve });
  if (hasActiveRequest) {
    return { ok: false, code: "HAS_ACTIVE_REQUEST", payout_reserve: reserve, effective_wallet: effectiveWallet };
  }
  if (amt > effectiveWallet) {
    return {
      ok: false,
      code: "INSUFFICIENT",
      required: amt,
      wallet: intRp(wallet),
      payout_reserve: reserve,
      effective_wallet: effectiveWallet,
      shortfall: amt - effectiveWallet,
    };
  }
  return {
    ok: true,
    amount: amt,
    wallet: intRp(wallet),
    payout_reserve: amt,
    effective_wallet: effectiveWallet - amt,
    withdrawable: effectiveWallet - amt,
  };
}

// Keputusan promo 50 pertama dari keadaan ledger saat ini.
// alreadyReceived: driver ini sudah pernah dikredit promo (idempoten).
// recipientCount: jumlah driver yang sudah menerima promo.
export function driverPromoDecision({ alreadyReceived = false, recipientCount = 0 } = {}) {
  const count = Math.max(0, intRp(recipientCount));
  const remaining = Math.max(0, DRIVER_PROMO_QUOTA - count);
  return {
    grant: !alreadyReceived && count < DRIVER_PROMO_QUOTA,
    already_received: Boolean(alreadyReceived),
    recipient_count: count,
    remaining,
    active: remaining > 0,
    amount: DRIVER_PROMO_AMOUNT,
    quota: DRIVER_PROMO_QUOTA,
  };
}

export function driverPromoStatus(recipientCount = 0) {
  const d = driverPromoDecision({ recipientCount });
  return {
    active: d.active,
    remaining: d.remaining,
    amount: d.amount,
    quota: d.quota,
  };
}

// Validasi top up dompet dari Saldo akun yang sama. Kunci idempotensi
// WAJIB dari klien (8–128 karakter aman) supaya retry jaringan tidak
// mendebit dua kali. Mengembalikan { ok:true, amount, key } atau
// { ok:false, code, ... } — route memetakannya ke HTTP.
export function validateDriverTopup({ amount, idempotencyKey, customerWalletBalance } = {}) {
  const key = typeof idempotencyKey === "string" ? idempotencyKey.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9:_-]{7,127}$/.test(key)) {
    return { ok: false, code: "IDEMPOTENCY_KEY_REQUIRED" };
  }
  // Parsing ketat bersama UI: "25.000" sah; "1e5"/"-50000"/"10000.5"
  // ditolak apa adanya, tidak diubah diam-diam (Number() lama
  // menerima "1e5" sebagai 100000).
  const parsed = parseRupiahAmount(amount, { min: DRIVER_TOPUP_MIN, max: DRIVER_TOPUP_MAX });
  if (!parsed.ok) {
    return { ok: false, code: "INVALID_AMOUNT", reason: parsed.code, min: DRIVER_TOPUP_MIN, max: DRIVER_TOPUP_MAX };
  }
  const amt = parsed.amount;
  if (customerWalletBalance != null && intRp(customerWalletBalance) < amt) {
    return {
      ok: false,
      code: "INSUFFICIENT_BALANCE",
      required: amt,
      balance: intRp(customerWalletBalance),
      shortfall: amt - intRp(customerWalletBalance),
    };
  }
  return { ok: true, amount: amt, key };
}

// Kunci ledger top up (satu kunci klien = satu pasangan entri).
export function driverTopupKeys(driverId, clientKey) {
  return {
    customer: `driver-topup:${driverId}:${clientKey}:customer`,
    wallet: `driver-topup:${driverId}:${clientKey}:wallet`,
  };
}

// Kunci ledger potongan Tunai per order (idempoten per kantong).
export function cashCommissionKeys(orderId) {
  return {
    bonus: `cash-commission:${orderId}:bonus`,
    wallet: `cash-commission:${orderId}:wallet`,
    platform: `cash-commission:${orderId}:platform`,
  };
}
