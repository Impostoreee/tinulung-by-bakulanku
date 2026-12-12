// Uji lokal saldo driver dua kantong (Andrea 11 Des 2026) — tanpa DB.
// Jalankan: node scripts/test-driver-balance.mjs
// Dompet = DRIVER_PAYABLE (top up + penghasilan, bisa ditarik),
// bonus = DRIVER_BONUS (promo, tidak bisa ditarik, hanya potongan).
// Fake client meniru insertLedger (ON CONFLICT idempotency_key DO
// NOTHING) + query saldo/promo/kunci advisory yang dipakai helper.
// DATABASE_URL dikosongkan supaya getCommissionPercent jatuh ke
// fallback tarif (T-Bike/T-Food komisi ongkir 5%).
delete process.env.DATABASE_URL;

const bal = await import("../app/lib/tinulung-driver-balance.js");
const helpers = await import("../app/lib/tinulung-helpers.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

function fakeClient() {
  const entries = [];
  const byKey = new Map();
  const client = {
    entries,
    payouts: [], // {driver_id, amount, status} untuk reserve
    seed(entry) {
      entries.push(entry);
      if (entry.idempotency_key) byKey.set(entry.idempotency_key, entry);
    },
    balance(account) {
      return entries
        .filter((e) => e.account === account)
        .reduce((s, e) => s + e.credit - e.debit, 0);
    },
    async query(text, params = []) {
      if (text.includes("pg_advisory_xact_lock")) return { rows: [{}], rowCount: 1 };
      if (text.includes("tinulung_tariff_configurations")) return { rows: [], rowCount: 0 };
      if (text.includes("to_regclass")) return { rows: [{ tbl: "tinulung_driver_payouts" }], rowCount: 1 };
      if (text.includes("FROM tinulung_driver_payouts")) {
        const rows = client.payouts.filter(
          (r) => r.driver_id === params[0] && r.status === "REQUESTED",
        );
        return {
          rows: [{
            reserve: rows.reduce((sum, r) => sum + r.amount, 0),
            active_count: rows.length,
          }],
          rowCount: 1,
        };
      }
      if (text.includes("INSERT INTO tinulung_ledger_entries")) {
        const [account, entry_type, ref_type, ref_id, debit, credit, key, description] = params;
        if (key && byKey.has(key)) return { rows: [], rowCount: 0 };
        const row = { account, entry_type, ref_type, ref_id, debit, credit, idempotency_key: key, description };
        entries.push(row);
        if (key) byKey.set(key, row);
        return { rows: [row], rowCount: 1 };
      }
      if (text.includes("idempotency_key IN")) {
        const rows = params.map((k) => byKey.get(k)).filter(Boolean);
        return { rows, rowCount: rows.length };
      }
      if (text.includes("COUNT(*)") && text.includes("LIKE")) {
        const total = entries.filter(
          (e) => e.idempotency_key?.startsWith("promo-first50:") && e.credit > 0,
        ).length;
        return { rows: [{ total }], rowCount: 1 };
      }
      if (text.includes("SUM(credit - debit)")) {
        return { rows: [{ balance: client.balance(params[0]) }], rowCount: 1 };
      }
      if (text.includes("WHERE idempotency_key = $1")) {
        const row = byKey.get(params[0]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      throw new Error(`query tak dikenal di fake client: ${text.slice(0, 90)}`);
    },
  };
  return client;
}

const seedBalance = (client, account, amount, key) =>
  client.seed({ account, entry_type: "TOPUP", ref_type: "TOPUP", ref_id: null, debit: 0, credit: amount, idempotency_key: key });

function orderBike(over = {}) {
  return {
    id: "order-bike-1",
    customer_id: "cust-1",
    driver_id: "driver-1",
    service_type: "T-Bike",
    variant: "Ojek Motor",
    payment_method: "Tunai",
    status: "IN_TRIP",
    total_fare: 18250, // tarif 16.250 + jasa 2.000
    fare_snapshot: { total: 16250, app_fee: 2000, promo: null },
    ...over,
  };
}
function orderFood(over = {}) {
  return {
    id: "order-food-1",
    customer_id: "cust-1",
    driver_id: "driver-1",
    service_type: "T-Food",
    variant: "Pemesanan makanan",
    payment_method: "Tunai",
    status: "IN_TRIP",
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

// ---------- 1. potongan per order (patokan Andrea) ----------
{
  const due = bal.commissionDueForOrder(orderBike(), { commissionPct: 5, appFee: 2000 });
  cek("T-Bike 16.250 bagian driver", due.driverShare, 15438);
  cek("T-Bike potongan 2.812 (812+jasa)", due.amount, 2812);
  const food = bal.commissionDueForOrder(orderFood(), { commissionPct: 5, appFee: 2000 });
  cek("T-Food Tunai total 5.000+600+2.000", food.amount, 7600);
  cek("T-Food komisi merchant", food.merchantCommission, 5000);
}

// ---------- 2. gerbang accept ----------
cek("gerbang cukup (dompet+bonus)", bal.driverBalanceGate({ wallet: 500, bonus: 312, required: 812 }),
  { required: 812, wallet: 500, bonus: 312, payout_reserve: 0, effective_wallet: 500, available: 812, can_accept: true, shortfall: 0 });
cek("gerbang kurang", bal.driverBalanceGate({ wallet: 500, bonus: 0, required: 812 }).shortfall, 312);
cek("gerbang saldo 0 ditolak", bal.driverBalanceGate({ wallet: 0, bonus: 0, required: 812 }).can_accept, false);
cek("gerbang potongan negatif = 0", bal.driverBalanceGate({ wallet: 0, bonus: 0, required: -4400 }).can_accept, true);

// ---------- 3. rencana potongan: bonus dulu ----------
cek("potong bonus dulu", bal.planCashCommission({ amount: 812, bonus: 500 }),
  { amount: 812, from_bonus: 500, from_wallet: 312 });
cek("potong bonus menutup semua", bal.planCashCommission({ amount: 812, bonus: 25000 }).from_wallet, 0);
cek("potong kurang -> dompet utang", bal.planCashCommission({ amount: 812, bonus: 100 }),
  { amount: 812, from_bonus: 100, from_wallet: 712 });
cek("potong negatif kredit dompet", bal.planCashCommission({ amount: -4400, bonus: 25000 }),
  { amount: -4400, from_bonus: 0, from_wallet: -4400 });

// ---------- 4. settle Tunai non-food + idempoten ----------
{
  const client = fakeClient();
  seedBalance(client, "DRIVER_BONUS:driver-1", 500, "promo-first50:driver-1");
  seedBalance(client, "DRIVER_PAYABLE:driver-1", 10000, "seed-wallet");
  const r1 = await helpers.settleOrderPayment(client, orderBike());
  cek("Tunai settled + cash_commission", [r1.settled, r1.cash_commission],
    [true, { amount: 2812, from_bonus: 500, from_wallet: 2312 }]);
  cek("Tunai bonus habis dulu", client.balance("DRIVER_BONUS:driver-1"), 0);
  cek("Tunai dompet terpotong sisa", client.balance("DRIVER_PAYABLE:driver-1"), 7688);
  cek("Tunai PLATFORM kredit 2812", client.balance("PLATFORM"), 2812);
  const sebelum = client.entries.length;
  const r2 = await helpers.settleOrderPayment(client, orderBike());
  cek("replay Tunai tidak dobel", [r2.settled, r2.reason, client.entries.length, r2.cash_commission],
    [false, "ALREADY_SETTLED", sebelum, { amount: 2812, from_bonus: 500, from_wallet: 2312 }]);
  cek("readCashCommission", await helpers.readCashCommission(client, "order-bike-1"),
    { amount: 2812, from_bonus: 500, from_wallet: 2312 });
}

// ---------- 5. settle Tunai saldo kurang: order tetap selesai ----------
{
  const client = fakeClient();
  seedBalance(client, "DRIVER_BONUS:driver-1", 100, "seed-bonus");
  const r = await helpers.settleOrderPayment(client, orderBike({ id: "order-bike-2" }));
  cek("Tunai kurang tetap settled", r.settled, true);
  cek("Tunai kurang dompet minus utang", client.balance("DRIVER_PAYABLE:driver-1"), -2712);
}

// ---------- 6. settle T-Food Tunai: ganti Batch D, tidak dobel ----------
{
  const client = fakeClient();
  seedBalance(client, "DRIVER_BONUS:driver-1", 25000, "promo-first50:driver-1");
  const r = await helpers.settleOrderPayment(client, orderFood());
  cek("T-Food Tunai cash_commission", r.cash_commission,
    { amount: 7600, from_bonus: 7600, from_wallet: 0 });
  cek("T-Food Tunai bonus berkurang", client.balance("DRIVER_BONUS:driver-1"), 17400);
  cek("T-Food Tunai dompet utuh", client.balance("DRIVER_PAYABLE:driver-1"), 0);
  cek("T-Food Tunai merchant tidak dikredit", client.balance("MERCHANT_PAYABLE:merchant-1"), 0);
  cek("T-Food Tunai PLATFORM 7.600", client.balance("PLATFORM"), 7600);
  cek("tidak ada kunci Batch D lama",
    client.entries.some((e) => e.idempotency_key?.includes("cash-deductions")), false);
}

// ---------- 7. Saldo/QRIS tidak dipotong dari saldo ----------
{
  const client = fakeClient();
  seedBalance(client, "DRIVER_BONUS:driver-1", 25000, "promo-first50:driver-1");
  const order = orderFood({ id: "order-food-saldo", payment_method: "Saldo" });
  seedBalance(client, "PLATFORM_HOLD", 64000, `pay:${order.id}:hold`);
  const r = await helpers.settleOrderPayment(client, order);
  cek("Saldo settled tanpa cash_commission", [r.settled, r.cash_commission], [true, null]);
  cek("Saldo bonus utuh", client.balance("DRIVER_BONUS:driver-1"), 25000);
  cek("Saldo dompet dapat bagi hasil", client.balance("DRIVER_PAYABLE:driver-1"), 11400);
  const qris = fakeClient();
  seedBalance(qris, "DRIVER_BONUS:driver-1", 25000, "promo-first50:driver-1");
  const rq = await helpers.settleOrderPayment(qris, orderBike({ payment_method: "QRIS" }));
  cek("QRIS tidak dipotong", [rq.settled, rq.cash_commission, qris.balance("DRIVER_BONUS:driver-1")],
    [false, null, 25000]);
}

// ---------- 8. promo 50 pertama: berhenti + idempoten ----------
cek("promo keputusan ke-50", bal.driverPromoDecision({ recipientCount: 49 }).grant, true);
cek("promo keputusan ke-51 ditolak", bal.driverPromoDecision({ recipientCount: 50 }).grant, false);
cek("promo status habis", bal.driverPromoStatus(50),
  { active: false, remaining: 0, amount: 25000, quota: 50 });
{
  const client = fakeClient();
  for (let i = 0; i < 49; i++) {
    seedBalance(client, `DRIVER_BONUS:driver-lama-${i}`, 25000, `promo-first50:driver-lama-${i}`);
  }
  const g1 = await helpers.grantDriverPromoIfEligible(client, "driver-50");
  cek("promo penerima ke-50 dapat", [g1.granted, g1.remaining], [true, 0]);
  cek("promo kredit bonus 25.000", client.balance("DRIVER_BONUS:driver-50"), 25000);
  const g2 = await helpers.grantDriverPromoIfEligible(client, "driver-51");
  cek("promo penerima ke-51 tidak dapat", [g2.granted, client.balance("DRIVER_BONUS:driver-51")], [false, 0]);
  const g3 = await helpers.grantDriverPromoIfEligible(client, "driver-50");
  cek("promo idempoten driver sama", [g3.granted, g3.already_received, client.balance("DRIVER_BONUS:driver-50")],
    [false, true, 25000]);
  cek("promo status publik", await helpers.getDriverPromoStatus(client),
    { active: false, remaining: 0, amount: 25000, quota: 50 });
}

// ---------- 9. top up dompet dari Saldo ----------
cek("topup di bawah min ditolak",
  bal.validateDriverTopup({ amount: 5000, idempotencyKey: "kunci-12345" }).code, "INVALID_AMOUNT");
cek("topup tanpa kunci ditolak",
  bal.validateDriverTopup({ amount: 20000, idempotencyKey: "" }).code, "IDEMPOTENCY_KEY_REQUIRED");
cek("topup saldo kurang ditolak",
  bal.validateDriverTopup({ amount: 20000, idempotencyKey: "kunci-12345", customerWalletBalance: 15000 }),
  { ok: false, code: "INSUFFICIENT_BALANCE", required: 20000, balance: 15000, shortfall: 5000 });
{
  const client = fakeClient();
  seedBalance(client, "CUSTOMER_WALLET:user-1", 50000, "seed-customer");
  const t1 = await helpers.transferCustomerWalletToDriverWallet(client,
    { userId: "user-1", driverId: "driver-1", amount: 20000, key: "kunci-12345" });
  cek("topup dompet bertambah", [t1.wallet, t1.customer_wallet_balance, t1.replayed], [20000, 30000, false]);
  const t2 = await helpers.transferCustomerWalletToDriverWallet(client,
    { userId: "user-1", driverId: "driver-1", amount: 20000, key: "kunci-12345" });
  cek("topup replay idempoten", [t2.replayed, t2.wallet, t2.customer_wallet_balance], [true, 20000, 30000]);
  let conflict = null;
  try {
    await helpers.transferCustomerWalletToDriverWallet(client,
      { userId: "user-1", driverId: "driver-1", amount: 25000, key: "kunci-12345" });
  } catch (err) { conflict = err.code; }
  cek("topup kunci sama jumlah beda konflik", conflict, "IDEMPOTENCY_CONFLICT");
  let insufficient = null;
  try {
    await helpers.transferCustomerWalletToDriverWallet(client,
      { userId: "user-1", driverId: "driver-1", amount: 40000, key: "kunci-99999" });
  } catch (err) { insufficient = [err.code, err.shortfall]; }
  cek("topup saldo kurang di ledger", insufficient, ["INSUFFICIENT_BALANCE", 10000]);
  cek("topup gagal tidak mengubah saldo",
    [client.balance("CUSTOMER_WALLET:user-1"), client.balance("DRIVER_PAYABLE:driver-1")], [30000, 20000]);
}

// Entri yatim (hanya kredit dompet, tanpa debit pasangannya) dengan
// kunci yang sama: replay TIDAK boleh dianggap sukses dan tidak
// boleh ada debit/kredit baru — konflik idempotensi.
{
  const client = fakeClient();
  seedBalance(client, "CUSTOMER_WALLET:user-2", 50000, "seed-customer-2");
  client.seed({
    account: "DRIVER_PAYABLE:driver-2", entry_type: "TOPUP", ref_type: "TOPUP",
    ref_id: "driver-2", debit: 0, credit: 20000,
    idempotency_key: "driver-topup:driver-2:kunci-yatim:wallet",
  });
  let orphan = null;
  try {
    await helpers.transferCustomerWalletToDriverWallet(client,
      { userId: "user-2", driverId: "driver-2", amount: 20000, key: "kunci-yatim" });
  } catch (err) { orphan = err.code; }
  cek("topup entri yatim konflik, bukan replay", orphan, "IDEMPOTENCY_CONFLICT");
  cek("topup entri yatim tidak mengubah saldo",
    [client.balance("CUSTOMER_WALLET:user-2"), client.balance("DRIVER_PAYABLE:driver-2")],
    [50000, 20000]);
}

// ---------- 10. tarik: bonus tidak ikut ----------
cek("withdrawable hanya dompet", bal.withdrawableBalance({ wallet: 30000, bonus: 25000 }), 30000);
cek("tarik 40.000 > withdrawable walau bonus besar",
  40000 > bal.withdrawableBalance({ wallet: 30000, bonus: 25000 }), true);
cek("min tarik tetap 25.000", bal.DRIVER_PAYOUT_MIN, 25000);

// ---------- 11. reserve payout (klaster D poin 9) ----------
// Dompet 30.000 dengan permintaan REQUESTED 25.000: saldo efektif
// 5.000. Gerbang potongan 812 lolos dari efektif+bonus, tetapi
// potongan 6.000 TIDAK lolos walau dompet mentah 30.000 cukup —
// jumlah tertahan tidak bisa dipakai dua kali. Bonus tidak ikut
// reserve: bonus 1.000 tetap penuh menutup gerbang.
cek("saldo efektif = dompet - reserve",
  bal.effectiveWalletBalance({ wallet: 30000, payoutReserve: 25000 }), 5000);
cek("gerbang memakai saldo efektif, bukan dompet mentah",
  bal.driverBalanceGate({ wallet: 30000, bonus: 0, payoutReserve: 25000, required: 6000 }),
  { required: 6000, wallet: 30000, bonus: 0, payout_reserve: 25000, effective_wallet: 5000, available: 5000, can_accept: false, shortfall: 1000 });
cek("gerbang efektif+bonus cukup",
  bal.driverBalanceGate({ wallet: 30000, bonus: 1000, payoutReserve: 25000, required: 6000 }).can_accept, true);
cek("withdrawable berkurang reserve",
  bal.withdrawableBalance({ wallet: 30000, bonus: 25000, payoutReserve: 25000 }), 5000);
cek("reserve negatif dinormalisasi 0",
  bal.effectiveWalletBalance({ wallet: 30000, payoutReserve: -5000 }), 30000);

// Validasi permintaan tarik baru.
cek("tarik melebihi saldo efektif ditolak",
  bal.validatePayoutRequest({ amount: 25000, wallet: 30000, payoutReserve: 10000, hasActiveRequest: false }).code,
  "INSUFFICIENT");
cek("tarik di atas dompet ditolak INSUFFICIENT",
  bal.validatePayoutRequest({ amount: 40000, wallet: 30000 }).code, "INSUFFICIENT");
cek("tarik sah me-reserve jumlahnya",
  bal.validatePayoutRequest({ amount: 25000, wallet: 30000 }),
  { ok: true, amount: 25000, wallet: 30000, payout_reserve: 25000, effective_wallet: 5000, withdrawable: 5000 });
cek("tarik di bawah min ditolak",
  bal.validatePayoutRequest({ amount: 10000, wallet: 30000 }).code, "INVALID_AMOUNT");

// Snapshot membaca reserve dari baris REQUESTED (PAID/REJECTED tidak
// menahan), withdrawable = saldo efektif.
{
  const client = fakeClient();
  seedBalance(client, "DRIVER_PAYABLE:driver-1", 30000, "seed-wallet-reserve");
  seedBalance(client, "DRIVER_BONUS:driver-1", 25000, "promo-first50:driver-1");
  client.payouts.push(
    { driver_id: "driver-1", amount: 25000, status: "REQUESTED" },
    { driver_id: "driver-1", amount: 99000, status: "PAID" },
    { driver_id: "driver-lain", amount: 77000, status: "REQUESTED" },
  );
  cek("snapshot reserve + efektif", await helpers.driverBalanceSnapshot(client, "driver-1"),
    { wallet: 30000, bonus: 25000, payout_reserve: 25000, active_payout_count: 1, effective_wallet: 5000, withdrawable: 5000 });
}

// Dua request bersamaan di bawah kunci saldo yang sama (pola route:
// lock -> snapshot -> validate -> insert): hanya satu yang lolos,
// yang kedua melihat reserve request pertama. Mutex di sini meniru
// pg_advisory_xact_lock; jaring DB-nya unique index parsial 046.
{
  const client = fakeClient();
  seedBalance(client, "DRIVER_PAYABLE:driver-1", 60000, "seed-wallet-race");
  let chain = Promise.resolve();
  const withLock = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };
  const requestPayout = (amount) =>
    withLock(async () => {
      const snap = await helpers.driverBalanceSnapshot(client, "driver-1");
      const decision = bal.validatePayoutRequest({
        amount,
        wallet: snap.wallet,
        payoutReserve: snap.payout_reserve,
        hasActiveRequest: snap.active_payout_count > 0,
      });
      if (decision.ok) {
        client.payouts.push({ driver_id: "driver-1", amount, status: "REQUESTED" });
      }
      return decision;
    });
  const [r1, r2] = await Promise.all([requestPayout(25000), requestPayout(25000)]);
  cek("dua request bersamaan: satu lolos satu HAS_ACTIVE_REQUEST",
    [r1.ok, r2.ok, r2.code, client.payouts.length],
    [true, false, "HAS_ACTIVE_REQUEST", 1]);
}

// Potongan Tunai selesai melebihi saldo efektif: tetap dipotong
// penuh bonus-dulu-baru-dompet, dompet boleh di bawah reserve/minus,
// baris REQUESTED (reserve) utuh untuk dibayar admin. PAID sesudahnya
// (debit amount dari reserve) tidak mengubah saldo efektif.
{
  const client = fakeClient();
  seedBalance(client, "DRIVER_PAYABLE:driver-1", 25500, "seed-wallet-cash-reserve");
  client.payouts.push({ driver_id: "driver-1", amount: 25000, status: "REQUESTED" });
  // Saldo efektif sebelum selesai: 500 < potongan 812.
  const r = await helpers.settleOrderPayment(client, orderBike({ id: "order-bike-reserve" }));
  cek("Tunai dengan reserve tetap settled + reserve dilaporkan",
    [r.settled, r.cash_commission, r.payout_reserve],
    [true, { amount: 2812, from_bonus: 0, from_wallet: 2812 }, 25000]);
  cek("dompet mentah turun di bawah reserve",
    client.balance("DRIVER_PAYABLE:driver-1"), 22688);
  cek("reserve REQUESTED utuh sesudah potongan",
    client.payouts, [{ driver_id: "driver-1", amount: 25000, status: "REQUESTED" }]);
  const snapBeforePaid = await helpers.driverBalanceSnapshot(client, "driver-1");
  cek("saldo efektif minus = utang potongan, bukan reserve hilang",
    snapBeforePaid.effective_wallet, -2312);
  // Admin PAID: debit 25.000 dari reserve + status PAID.
  client.seed({ account: "DRIVER_PAYABLE:driver-1", entry_type: "PAYOUT", ref_type: "PAYOUT", ref_id: "payout-1", debit: 25000, credit: 0, idempotency_key: "payout:payout-1" });
  client.payouts[0].status = "PAID";
  const snapAfterPaid = await helpers.driverBalanceSnapshot(client, "driver-1");
  cek("PAID debit dari reserve: efektif tidak berubah, reserve lepas",
    [snapAfterPaid.wallet, snapAfterPaid.payout_reserve, snapAfterPaid.effective_wallet],
    [-2312, 0, -2312]);
}

// Migrasi 046: unique index parsial satu REQUESTED aktif.
{
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../db/migrations/047_tinulung_driver_payout_reserve.sql", import.meta.url), "utf8");
  cek("migrasi 047 unique parsial REQUESTED",
    /CREATE UNIQUE INDEX[\s\S]*tinulung_driver_payouts \(driver_id\)[\s\S]*WHERE status = 'REQUESTED'/.test(sql),
    true);
}

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
