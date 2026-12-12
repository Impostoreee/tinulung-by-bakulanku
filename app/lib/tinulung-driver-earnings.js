// Pendapatan driver yang jujur (klaster D poin 10, 12 Des 2026).
// Modul MURNI (tanpa DB) supaya klasifikasinya bisa diuji lokal
// (scripts/test-driver-earnings.mjs); query-nya di
// app/api/tinulung/drivers/me/earnings/route.js.
//
// Komponen penghasilan driver — dibedakan dari struktur ledger +
// settle existing (tinulung-helpers.js), TANPA mengubah settle:
//   1. Bagi hasil trip Saldo: kredit PAYMENT ke DRIVER_PAYABLE
//      kunci `settle:<order_id>:driver`.
//   2. Tip: kredit ref_type TIP ke DRIVER_PAYABLE (Saldo kunci
//      `tip:<order_id>:driver`, QRIS kunci `tip:<order_id>`) — 100%
//      milik driver, masuk pendapatan.
//   3. Bagian driver order Tunai: TIDAK ada kredit ledger (driver
//      memegang tunai pelanggan; yang dicatat hanya potongan ke
//      Tinulung `cash-commission:<order_id>:bonus|wallet|platform`).
//      Bagiannya diturunkan dari potongan tercatat + snapshot order
//      (cashOrderDriverShare di bawah) — bukan Rp0.
// BUKAN penghasilan:
//   - Penggantian harga barang T-Mart/T-Shop: kredit PAYMENT kunci
//     `settle:<order_id>:goods:driver` — uang barang pelanggan yang
//     ditalangi driver, bukan tarif; dikeluarkan dari semua total.
//   - Top up (TOPUP), koreksi admin (DEDUCTION), penarikan (PAYOUT),
//     potongan Tunai (CASH_COMMISSION — termasuk kredit subsidi
//     voucher; bagian driver Tunai sudah dihitung penuh di poin 3,
//     menghitung subsidinya lagi = dobel), promo bonus (kantong
//     DRIVER_BONUS, bukan dompet).
import { orderFullFare } from "./tinulung-fare.js";
import { orderMerchantMoney } from "./tinulung-merchant-money.js";
import { commissionDueForOrder } from "./tinulung-driver-balance.js";

function intRp(value) {
  const n = Math.round(Number(value) || 0);
  return Number.isFinite(n) ? n : 0;
}

// Kunci ledger penggantian harga barang (settle Saldo T-Mart/T-Shop).
export function isGoodsReimbursementKey(idempotencyKey) {
  return /^settle:.+:goods:driver$/.test(String(idempotencyKey ?? ""));
}

// Jumlah penghasilan dari SATU entri ledger dompet driver; 0 bila
// entri itu bukan penghasilan (lihat daftar di kepala file).
export function ledgerEarningAmount(entry) {
  const credit = intRp(entry?.credit);
  if (credit <= 0) return 0;
  if (entry?.ref_type === "TIP") return credit;
  if (entry?.ref_type === "PAYMENT" && !isGoodsReimbursementKey(entry?.idempotency_key)) {
    return credit;
  }
  return 0;
}

// Fragmen SQL yang sama persis dengan ledgerEarningAmount untuk kolom
// tanpa alias (route earnings memakai alias le. di sebagian query —
// di sana kondisinya ditulis ulang dengan alias, jaga tetap selaras).
export const DRIVER_EARNING_LEDGER_CONDITION = `(
  (ref_type = 'TIP' AND credit > 0)
  OR (ref_type = 'PAYMENT' AND credit > 0
      AND COALESCE(idempotency_key, '') NOT LIKE 'settle:%:goods:driver')
)`;

// Bagian driver satu order Tunai COMPLETED.
// cashCommissionAmount = total potongan tercatat di ledger
// (bonus+dompet, bisa negatif = subsidi voucher) atau null bila
// tidak ada catatan (potongan 0 tidak menulis entri; order Tunai
// lama sebelum settle dua kantong juga tanpa catatan).
//   - Ada catatan: turunan eksak dari angka yang benar-benar
//     dipotong saat selesai, tidak terpengaruh perubahan persen
//     komisi sesudahnya:
//       non-food: bagian = tarif penuh - potongan
//         (potongan non-food = tarif penuh - bagian, definisi
//         commissionDueForOrder).
//       T-Food: potongan = komisi merchant + komisi ongkir + jasa
//         dan komisi ongkir = (total - makanan - bagian) - jasa,
//         jadi bagian = total - makanan + komisi merchant - potongan.
//   - Tanpa catatan: hitung ulang commissionDueForOrder dengan
//     persen komisi layanan saat ini (pemanggil meneruskannya).
// Hasil tidak pernah negatif; harga barang/makanan tidak ikut.
export function cashOrderDriverShare(order, { cashCommissionAmount = null, commissionPct, appFee = 0 } = {}) {
  if (cashCommissionAmount != null && Number.isFinite(Number(cashCommissionAmount))) {
    const amount = intRp(cashCommissionAmount);
    const merchantMoney = orderMerchantMoney(order);
    const share = merchantMoney
      ? intRp(order?.total_fare) - merchantMoney.foodTotal + merchantMoney.commissionAmount - amount
      : orderFullFare(order) - amount;
    return Math.max(0, share);
  }
  return Math.max(
    0,
    commissionDueForOrder(order, { commissionPct, appFee }).driverShare,
  );
}

// Tanggal kalender WIB (YYYY-MM-DD) satu waktu — batas hari/bulan
// pendapatan memakai Asia/Jakarta, sama dengan query SQL earnings.
export function wibDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Ringkasan peristiwa penghasilan Tunai [{ amount, completed_at }]:
// total seumur, hari ini + bulan ini (WIB), total per hari WIB untuk
// grafik series, dan jumlah trip (semua + hari ini). `now` bisa
// diteruskan uji supaya batas harinya deterministik.
export function summarizeCashEarnings(events = [], { now = new Date() } = {}) {
  const todayKey = wibDateKey(now);
  const monthKey = todayKey ? todayKey.slice(0, 7) : null;
  const daily = new Map();
  let total = 0;
  let today = 0;
  let thisMonth = 0;
  let trips = 0;
  let tripsToday = 0;
  for (const event of events) {
    const amount = intRp(event?.amount);
    const dayKey = wibDateKey(event?.completed_at);
    total += amount;
    trips += 1;
    if (dayKey) {
      daily.set(dayKey, (daily.get(dayKey) ?? 0) + amount);
      if (dayKey === todayKey) {
        today += amount;
        tripsToday += 1;
      }
      if (monthKey && dayKey.slice(0, 7) === monthKey) thisMonth += amount;
    }
  }
  return { total, today, thisMonth, trips, tripsToday, daily };
}
