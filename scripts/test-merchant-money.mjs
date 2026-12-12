// Uji lokal uang merchant T-Food (Batch D) — tanpa DB.
// Jalankan: node scripts/test-merchant-money.mjs
// Fake client meniru insertLedger (ON CONFLICT idempotency_key DO
// NOTHING) + query ledger/cancel yang dipakai tinulung-helpers.js.
// DATABASE_URL sengaja dikosongkan supaya getCommissionPercent jatuh
// ke fallback tarif (T-Food/T-Bike komisi ongkir 5%).
delete process.env.DATABASE_URL;

const { merchantMoneySnapshot, splitFoodOrderMoney, orderMerchantMoney } =
  await import("../app/lib/tinulung-merchant-money.js");
const { settleOrderPayment, cancelOrderInTx, serializeOrder } = await import(
  "../app/lib/tinulung-helpers.js"
);

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---------- fake ledger client ----------
function fakeClient() {
  const entries = [];
  const byKey = new Map();
  const client = {
    entries,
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
      // Saldo driver dua kantong (11 Des 2026): kunci advisory +
      // baca potongan Tunai tercatat + saldo per akun.
      if (text.includes("pg_advisory_xact_lock")) return { rows: [{}], rowCount: 1 };
      // Reserve payout (klaster D): fake ini tidak punya permintaan
      // penarikan, reserve selalu 0.
      if (text.includes("FROM tinulung_driver_payouts")) {
        return { rows: [{ reserve: 0, active_count: 0 }], rowCount: 1 };
      }
      if (text.includes("idempotency_key IN")) {
        const rows = params.map((k) => byKey.get(k)).filter(Boolean);
        return { rows, rowCount: rows.length };
      }
      if (text.includes("SUM(credit - debit)")) {
        return { rows: [{ balance: client.balance(params[0]) }], rowCount: 1 };
      }
      if (text.includes("INSERT INTO tinulung_ledger_entries")) {
        const [account, entry_type, ref_type, ref_id, debit, credit, key, description] = params;
        if (key && byKey.has(key)) return { rows: [], rowCount: 0 }; // ON CONFLICT DO NOTHING
        const row = { account, entry_type, ref_type, ref_id, debit, credit, idempotency_key: key, description };
        entries.push(row);
        if (key) byKey.set(key, row);
        return { rows: [row], rowCount: 1 };
      }
      if (text.includes("FROM tinulung_ledger_entries WHERE idempotency_key")) {
        return { rows: byKey.has(params[0]) ? [{ "?column?": 1 }] : [], rowCount: byKey.has(params[0]) ? 1 : 0 };
      }
      if (text.includes("UPDATE tinulung_orders") && text.includes("CANCELLED")) {
        return { rows: [{ id: params[0], status: "CANCELLED" }], rowCount: 1 };
      }
      if (text.includes("to_regclass")) return { rows: [{ tbl: null }], rowCount: 1 };
      if (text.includes("INSERT INTO tinulung_order_state_logs")) return { rows: [], rowCount: 1 };
      throw new Error(`query tak dikenal di fake client: ${text.slice(0, 80)}`);
    },
  };
  return client;
}

const MERCHANT = "11111111-1111-1111-1111-111111111111";
function orderFood(over = {}) {
  return {
    id: "order-food-1",
    customer_id: "cust-1",
    driver_id: "driver-1",
    service_type: "T-Food",
    variant: "Pemesanan makanan",
    payment_method: "Saldo",
    status: "IN_TRIP",
    total_fare: 64000,
    merchant_id: MERCHANT,
    merchant_food_total: 50000,
    merchant_commission_percent: 10,
    merchant_commission_amount: 5000,
    merchant_net_amount: 45000,
    fare_snapshot: {
      total: 12000, // ongkir penuh sebelum voucher
      app_fee: 2000,
      food_order: {
        merchant_id: MERCHANT,
        merchant_nama: "Warung Uji",
        items: [{ menu_id: "m1", nama: "Nasi", kategori: "Makanan", harga: 50000, qty: 1, subtotal: 50000 }],
        total: 50000,
        note: null,
        commission_percent: 10,
        commission_amount: 5000,
        net_amount: 45000,
      },
      promo: null,
    },
    ...over,
  };
}
function seedHold(client, order) {
  client.seed({ account: `CUSTOMER_WALLET:${order.customer_id}`, entry_type: "PAYMENT", ref_type: "PAYMENT", ref_id: order.id, debit: order.total_fare, credit: 0, idempotency_key: `pay:${order.id}` });
  client.seed({ account: "PLATFORM_HOLD", entry_type: "PAYMENT", ref_type: "PAYMENT", ref_id: order.id, debit: 0, credit: order.total_fare, idempotency_key: `pay:${order.id}:hold` });
}

// ---------- 1. fungsi murni: patokan wajib ----------
const patokan = splitFoodOrderMoney({
  foodTotal: 50000, commissionPct: 10, fullFare: 12000,
  totalFare: 64000, appFee: 2000, driverCommissionPct: 5,
});
cek("patokan merchantNet", patokan.merchantNet, 45000);
cek("patokan merchantCommission", patokan.merchantCommission, 5000);
cek("patokan driverShare", patokan.driverShare, 11400);
cek("patokan rideCommission", patokan.rideCommission, 600);
cek("patokan Tinulung total", patokan.merchantCommission + patokan.rideCommission + patokan.appFee, 7600);
cek("patokan jumlah kredit Saldo = totalFare", patokan.saldoCreditsTotal, 64000);
cek("patokan potongan Tunai", patokan.cashDeductions, 7600);
cek("patokan driver Tunai bersih", 64000 - 45000 - patokan.cashDeductions, 11400);

// ---------- 2. voucher ongkir 5.000 ----------
const voucher = splitFoodOrderMoney({
  foodTotal: 50000, commissionPct: 10, fullFare: 12000,
  totalFare: 59000, appFee: 2000, driverCommissionPct: 5,
});
cek("voucher komisi makanan tetap", voucher.merchantCommission, 5000);
cek("voucher merchantNet tetap", voucher.merchantNet, 45000);
cek("voucher driverShare tetap (ongkir penuh)", voucher.driverShare, 11400);
cek("voucher rideCommission", voucher.rideCommission, -4400);
cek("voucher jumlah kredit = 59.000", voucher.saldoCreditsTotal, 59000);

// ---------- 3. pembulatan ----------
cek("bulat 33.333 @10%", merchantMoneySnapshot({ foodTotal: 33333, commissionPercent: 10 }),
  { foodTotal: 33333, commissionPercent: 10, commissionAmount: 3333, netAmount: 30000 });
cek("persen kosong -> bawaan 10", merchantMoneySnapshot({ foodTotal: 50000 }).commissionAmount, 5000);

// ---------- 4. settle Saldo T-Food + idempotensi ----------
{
  const client = fakeClient();
  const order = orderFood();
  seedHold(client, order);
  const r1 = await settleOrderPayment(client, order);
  cek("settle Saldo settled", r1.settled, true);
  cek("settle Saldo driver", client.balance("DRIVER_PAYABLE:driver-1"), 11400);
  cek("settle Saldo merchant", client.balance(`MERCHANT_PAYABLE:${MERCHANT}`), 45000);
  cek("settle Saldo PLATFORM (5000+600+2000)", client.balance("PLATFORM"), 7600);
  cek("settle Saldo PLATFORM_HOLD habis", client.balance("PLATFORM_HOLD"), 0);
  const keys = client.entries.map((e) => e.idempotency_key);
  cek("settle Saldo kunci merchant", keys.includes("settle:order-food-1:merchant"), true);
  cek("settle Saldo kunci komisi merchant", keys.includes("settle:order-food-1:merchant-commission"), true);
  cek("settle Saldo ref komisi merchant",
    client.entries.find((e) => e.idempotency_key === "settle:order-food-1:merchant-commission")?.ref_type,
    "MERCHANT_COMMISSION");
  const sebelum = client.entries.length;
  const r2 = await settleOrderPayment(client, order); // replay
  cek("replay Saldo tidak dobel", [r2.settled, r2.reason, client.entries.length], [false, "ALREADY_SETTLED", sebelum]);
  cek("replay Saldo merchant tetap", client.balance(`MERCHANT_PAYABLE:${MERCHANT}`), 45000);
}

// ---------- 5. settle Tunai T-Food + idempotensi ----------
{
  const client = fakeClient();
  const order = orderFood({ id: "order-food-tunai", payment_method: "Tunai" });
  const r1 = await settleOrderPayment(client, order);
  cek("settle Tunai settled", r1.settled, true);
  cek("settle Tunai merchant TIDAK dikredit", client.balance(`MERCHANT_PAYABLE:${MERCHANT}`), 0);
  cek("settle Tunai debit dompet driver (bonus 0, boleh minus)", client.balance("DRIVER_PAYABLE:driver-1"), -7600);
  cek("settle Tunai PLATFORM (5000+600+2000)", client.balance("PLATFORM"), 7600);
  cek("settle Tunai bersih driver dari tunai", 64000 - 45000 + client.balance("DRIVER_PAYABLE:driver-1"), 11400);
  const sebelum = client.entries.length;
  const r2 = await settleOrderPayment(client, order); // replay
  cek("replay Tunai tidak dobel", [r2.settled, r2.reason, client.entries.length], [false, "ALREADY_SETTLED", sebelum]);
  const tanpaDriver = await settleOrderPayment(fakeClient(), orderFood({ payment_method: "Tunai", driver_id: null }));
  cek("Tunai tanpa driver", [tanpaDriver.settled, tanpaDriver.reason], [false, "NO_DRIVER"]);
}

// ---------- 6. settle Saldo + voucher ongkir ----------
{
  const client = fakeClient();
  const order = orderFood({ id: "order-food-voucher", total_fare: 59000 });
  order.fare_snapshot = { ...order.fare_snapshot, promo: { id: "x", discount_amount: 5000, total_before_discount: 12000 } };
  seedHold(client, order);
  await settleOrderPayment(client, order);
  cek("voucher settle merchant", client.balance(`MERCHANT_PAYABLE:${MERCHANT}`), 45000);
  cek("voucher settle driver", client.balance("DRIVER_PAYABLE:driver-1"), 11400);
  cek("voucher settle PLATFORM (5000-4400+2000)", client.balance("PLATFORM"), 2600);
  cek("voucher settle jumlah = 59.000",
    client.balance(`MERCHANT_PAYABLE:${MERCHANT}`) + client.balance("DRIVER_PAYABLE:driver-1") + client.balance("PLATFORM"),
    59000);
}

// ---------- 7. order lama tanpa kolom snapshot ----------
{
  const lama = orderFood({
    id: "order-food-lama",
    merchant_food_total: null, merchant_commission_percent: null,
    merchant_commission_amount: null, merchant_net_amount: null,
  });
  lama.fare_snapshot = { total: 12000, app_fee: 2000, food_order: { merchant_id: MERCHANT, merchant_nama: "Warung Uji", items: [], total: 50000, note: null }, promo: null };
  // Batch F Fase 2: field promo aditif (sebelum diskon/diskon/promo
  // id); order lama tanpa promo -> sebelum = total, diskon 0.
  cek("order lama turunan snapshot", orderMerchantMoney(lama),
    { merchantId: MERCHANT, foodTotal: 50000, commissionPercent: 10, commissionAmount: 5000, netAmount: 45000, foodTotalBeforeDiscount: 50000, discountAmount: 0, promoId: null });
  const client = fakeClient();
  seedHold(client, lama);
  await settleOrderPayment(client, lama);
  cek("order lama settle merchant", client.balance(`MERCHANT_PAYABLE:${MERCHANT}`), 45000);
  cek("order lama settle PLATFORM", client.balance("PLATFORM"), 7600);
}

// ---------- 8. regresi non-food (angka persis seperti sebelum Batch D) ----------
{
  const client = fakeClient();
  const order = {
    id: "order-bike-1", customer_id: "cust-1", driver_id: "driver-1",
    service_type: "T-Bike", variant: "Ojek Motor", payment_method: "Saldo",
    status: "IN_TRIP", total_fare: 14000, merchant_id: null,
    fare_snapshot: { total: 12000, app_fee: 2000, food_order: null, promo: null },
  };
  seedHold(client, order);
  const r = await settleOrderPayment(client, order);
  cek("non-food driver", client.balance("DRIVER_PAYABLE:driver-1"), 11400);
  cek("non-food PLATFORM (600+2000)", client.balance("PLATFORM"), 2600);
  cek("non-food tanpa entri merchant",
    client.entries.some((e) => e.account.startsWith("MERCHANT_PAYABLE")), false);
  cek("non-food merchant null", r.merchant, null);

  const client2 = fakeClient();
  const order2 = { ...order, id: "order-bike-voucher", total_fare: 9000 };
  order2.fare_snapshot = { total: 12000, app_fee: 2000, food_order: null, promo: { id: "x", discount_amount: 5000, total_before_discount: 12000 } };
  seedHold(client2, order2);
  await settleOrderPayment(client2, order2);
  cek("non-food voucher driver", client2.balance("DRIVER_PAYABLE:driver-1"), 11400);
  cek("non-food voucher PLATFORM (-4400+2000)", client2.balance("PLATFORM"), -2400);
}

// ---------- 9. QRIS: tidak ada entri ----------
{
  const client = fakeClient();
  const r = await settleOrderPayment(client, orderFood({ payment_method: "QRIS" }));
  cek("QRIS tidak settle", [r.settled, client.entries.length], [false, 0]);
}

// ---------- 10. batal sebelum selesai: nol entri merchant ----------
{
  const client = fakeClient();
  const order = orderFood({ id: "order-food-batal", status: "ARRIVED" });
  seedHold(client, order);
  await cancelOrderInTx(client, order, { id: "cust-1", role: "CUSTOMER" });
  cek("batal Saldo refund penuh ke pelanggan", client.balance("CUSTOMER_WALLET:cust-1"), 0); // -64.000 + 64.000
  cek("batal Saldo PLATFORM_HOLD habis", client.balance("PLATFORM_HOLD"), 0);
  cek("batal Saldo nol entri merchant",
    client.entries.filter((e) => e.account.startsWith("MERCHANT_PAYABLE") || e.ref_type === "MERCHANT_COMMISSION").length, 0);

  const clientTunai = fakeClient();
  const orderTunai = orderFood({ id: "order-food-batal-tunai", status: "ARRIVED", payment_method: "Tunai" });
  await cancelOrderInTx(clientTunai, orderTunai, { id: "cust-1", role: "CUSTOMER" });
  // Celah jujur: talangan driver ke warung tidak tercatat di ledger,
  // batal Tunai dari ARRIVED tidak menghasilkan entri apa pun.
  cek("batal Tunai ARRIVED nol entri ledger", clientTunai.entries.length, 0);
}

// ---------- 11. serialisasi publik tidak membocorkan komisi ----------
{
  const pub = serializeOrder(orderFood());
  const teks = JSON.stringify(pub);
  cek("publik tanpa commission", teks.includes("commission"), false);
  cek("publik tanpa net_amount", teks.includes("net_amount"), false);
  // Batch F Fase 2: total_before_discount + merchant_promo (yang
  // dilihat pelanggan) ikut publik; komisi/bersih tetap tidak.
  cek("publik food_order kunci", Object.keys(pub.food_order).sort(),
    ["items", "merchant_nama", "merchant_promo", "note", "total", "total_before_discount"]);
}

console.log(gagal === 0 ? "\nSEMUA UJI LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
