// Uji lokal pendapatan driver jujur (klaster D poin 10) — tanpa DB.
// Jalankan: node scripts/test-driver-earnings.mjs
// Komponen: bagi hasil Saldo (PAYMENT settle:<id>:driver) + tip (TIP)
// + bagian driver Tunai (turunan potongan tercatat) = penghasilan.
// Penggantian harga barang (settle:<id>:goods:driver), top up,
// koreksi admin, penarikan, dan potongan Tunai BUKAN penghasilan.
delete process.env.DATABASE_URL;

const earn = await import("../app/lib/tinulung-driver-earnings.js");
const bal = await import("../app/lib/tinulung-driver-balance.js");
const { buildEarningsSeries } = await import("../app/lib/tinulung-earnings-series.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---------- 1. klasifikasi entri ledger dompet ----------
cek("bagi hasil Saldo = penghasilan",
  earn.ledgerEarningAmount({ ref_type: "PAYMENT", credit: 15438, debit: 0, idempotency_key: "settle:order-1:driver" }),
  15438);
cek("tip Saldo = penghasilan",
  earn.ledgerEarningAmount({ ref_type: "TIP", credit: 5000, debit: 0, idempotency_key: "tip:order-1:driver" }),
  5000);
cek("tip QRIS = penghasilan",
  earn.ledgerEarningAmount({ ref_type: "TIP", credit: 5000, debit: 0, idempotency_key: "tip:order-1" }),
  5000);
cek("harga barang T-Mart/T-Shop BUKAN penghasilan",
  earn.ledgerEarningAmount({ ref_type: "PAYMENT", credit: 75000, debit: 0, idempotency_key: "settle:order-2:goods:driver" }),
  0);
cek("top up BUKAN penghasilan",
  earn.ledgerEarningAmount({ ref_type: "TOPUP", credit: 50000, debit: 0, idempotency_key: "driver-topup:driver-1:kunci:wallet" }),
  0);
cek("koreksi admin BUKAN penghasilan",
  earn.ledgerEarningAmount({ ref_type: "DEDUCTION", credit: 0, debit: 10000, idempotency_key: "admindeduct:driver-1:x" }),
  0);
cek("penarikan BUKAN penghasilan",
  earn.ledgerEarningAmount({ ref_type: "PAYOUT", credit: 0, debit: 25000, idempotency_key: "payout:payout-1" }),
  0);
cek("potongan Tunai BUKAN penghasilan (bagian dihitung terpisah)",
  earn.ledgerEarningAmount({ ref_type: "CASH_COMMISSION", credit: 0, debit: 812, idempotency_key: "cash-commission:order-1:wallet" }),
  0);
cek("kredit subsidi voucher BUKAN penghasilan dobel",
  earn.ledgerEarningAmount({ ref_type: "CASH_COMMISSION", credit: 4400, debit: 0, idempotency_key: "cash-commission:order-3:wallet" }),
  0);
cek("kondisi SQL selaras: TIP masuk, goods keluar",
  earn.DRIVER_EARNING_LEDGER_CONDITION.includes("ref_type = 'TIP'") &&
    earn.DRIVER_EARNING_LEDGER_CONDITION.includes("NOT LIKE 'settle:%:goods:driver'"),
  true);

// ---------- 2. bagian driver order Tunai ----------
function orderBike(over = {}) {
  return {
    id: "order-bike-1",
    driver_id: "driver-1",
    service_type: "T-Bike",
    variant: "Ojek Motor",
    payment_method: "Tunai",
    status: "COMPLETED",
    total_fare: 18250, // tarif 16.250 + jasa 2.000
    fare_snapshot: { total: 16250, app_fee: 2000, promo: null },
    ...over,
  };
}
function orderFood(over = {}) {
  return {
    id: "order-food-1",
    driver_id: "driver-1",
    service_type: "T-Food",
    variant: "Pemesanan makanan",
    payment_method: "Tunai",
    status: "COMPLETED",
    total_fare: 64000, // makanan 50.000 + ongkir 12.000 + jasa 2.000
    merchant_id: "merchant-1",
    merchant_food_total: 50000,
    merchant_commission_percent: 10,
    merchant_commission_amount: 5000,
    merchant_net_amount: 45000,
    fare_snapshot: {
      total: 12000,
      app_fee: 2000,
      food_order: { merchant_id: "merchant-1", total: 50000 },
      promo: null,
    },
    ...over,
  };
}

// Patokan Andrea: tarif penuh 16.250, potongan tercatat 812 ->
// bagian driver 15.438 (sama dengan ringkasan selesai trip), bukan 0.
cek("Tunai non-food dari potongan tercatat",
  earn.cashOrderDriverShare(orderBike(), { cashCommissionAmount: 812 }),
  15438);
// Potongan tercatat menang atas persen komisi yang berubah sesudahnya.
cek("Tunai potongan tercatat eksak walau komisi berubah",
  earn.cashOrderDriverShare(orderBike(), { cashCommissionAmount: 1625, commissionPct: 5 }),
  14625);
// Tanpa catatan (potongan 0 / order lama): hitung ulang rumus settle.
cek("Tunai tanpa catatan hitung ulang",
  earn.cashOrderDriverShare(orderBike(), { cashCommissionAmount: null, commissionPct: 5, appFee: 2000 }),
  bal.commissionDueForOrder(orderBike(), { commissionPct: 5, appFee: 2000 }).driverShare);
// T-Food: potongan 7.600 (5.000+600+2.000) -> bagian ongkir 11.400;
// harga makanan 50.000 tidak ikut penghasilan.
cek("Tunai T-Food dari potongan tercatat",
  earn.cashOrderDriverShare(orderFood(), { cashCommissionAmount: 7600 }),
  11400);
cek("Tunai T-Food tanpa catatan hitung ulang",
  earn.cashOrderDriverShare(orderFood(), { cashCommissionAmount: null, commissionPct: 5, appFee: 2000 }),
  11400);
// Subsidi voucher: potongan negatif tercatat, bagian tetap penuh.
cek("Tunai subsidi voucher bagian tetap",
  earn.cashOrderDriverShare(orderBike(), { cashCommissionAmount: 812 }),
  15438);

// ---------- 3. ringkasan Tunai: hari/bulan WIB + series ----------
// Sekarang: 12 Des 2026 09:00 WIB = 02:00 UTC.
const now = new Date("2026-12-12T02:00:00.000Z");
const events = [
  // Hari ini WIB (12 Des 08:00 WIB).
  { amount: 15438, completed_at: "2026-12-12T01:00:00.000Z" },
  // Kemarin WIB tapi masih bulan ini (11 Des 23:30 WIB = 16:30 UTC).
  { amount: 11400, completed_at: "2026-12-11T16:30:00.000Z" },
  // Bulan lalu WIB (30 Nov 23:00 WIB = 16:00 UTC).
  { amount: 10000, completed_at: "2026-11-30T16:00:00.000Z" },
];
const cash = earn.summarizeCashEarnings(events, { now });
cek("Tunai total seumur", cash.total, 36838);
cek("Tunai hari ini WIB", cash.today, 15438);
cek("Tunai bulan ini WIB", cash.thisMonth, 26838);
cek("Tunai trip + trip hari ini", [cash.trips, cash.tripsToday], [3, 1]);
cek("Tunai per hari WIB untuk series",
  [...cash.daily.entries()].sort(),
  [["2026-11-30", 10000], ["2026-12-11", 11400], ["2026-12-12", 15438]]);

// Gabungan ledger (Saldo+tip) + Tunai masuk batang series yang sama:
// hari ini = bagi hasil Saldo 20.000 + tip 5.000 + Tunai 15.438.
const series = buildEarningsSeries(
  [
    { day: "2026-12-12", total: 25000 },
    ...[...cash.daily].map(([day, total]) => ({ day, total })),
  ],
  now,
);
cek("series hari terakhir gabungan ledger+Tunai",
  series.day[series.day.length - 1],
  { label: "Sab", total: 40438, period_start: "2026-12-12" });
cek("series bulan ini gabungan",
  series.month[series.month.length - 1].total,
  25000 + 26838);

// Batas WIB: 00:30 WIB 12 Des = 17:30 UTC 11 Des, tetap hari ini.
cek("batas tengah malam WIB",
  earn.summarizeCashEarnings(
    [{ amount: 7000, completed_at: "2026-12-11T17:30:00.000Z" }],
    { now },
  ).today,
  7000);

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
