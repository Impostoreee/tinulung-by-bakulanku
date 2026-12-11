// Uji lokal promo mandiri merchant T-Food (Batch F Fase 2) — tanpa DB.
// Jalankan: node scripts/test-merchant-promo.mjs
// Fake client meniru tabel tinulung_merchant_promos + penanda
// merchant_promo_quota_released_at di order (penanda /*mpromo:...*/
// di SQL lib) dan query cancelOrderInTx yang relevan.
// Patokan wajib: makanan 50.000, promo 20% maks 8.000 -> diskon
// 8.000, dibayar 42.000, komisi 10% = 4.200, bersih 37.800.
delete process.env.DATABASE_URL;

const promo = await import("../app/lib/tinulung-merchant-promo.js");
const { merchantMoneySnapshot, splitFoodOrderMoney, orderMerchantMoney } =
  await import("../app/lib/tinulung-merchant-money.js");
const { cancelOrderInTx, serializeOrder } = await import(
  "../app/lib/tinulung-helpers.js"
);

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

const MERCHANT = "11111111-1111-1111-1111-111111111111";
const PROMO_ID = "22222222-2222-2222-2222-222222222222";
const NOW = new Date("2026-12-11T12:00:00+07:00");
function promoRow(over = {}) {
  return {
    id: PROMO_ID,
    merchant_id: MERCHANT,
    nama: "Diskon akhir pekan",
    persen_diskon: 20,
    min_belanja: 0,
    maks_diskon: 8000,
    mulai_at: "2026-12-01T00:00:00+07:00",
    selesai_at: "2026-12-31T23:59:59+07:00",
    kuota: null,
    kuota_terpakai: 0,
    aktif: true,
    created_at: "2026-12-01T00:00:00+07:00",
    ...over,
  };
}

// ---------- validasi isian ----------
const valid = promo.validateMerchantPromoInput({
  nama: " Diskon akhir pekan ",
  persen_diskon: 20,
  min_belanja: 30000,
  maks_diskon: 8000,
  mulai_at: "2026-12-11T00:00:00+07:00",
  selesai_at: "2026-12-18T23:59:59+07:00",
  kuota: 100,
  aktif: true,
});
cek("validasi promo sah", [valid.error ?? null, valid.value?.nama, valid.value?.persen_diskon], [null, "Diskon akhir pekan", 20]);
for (const [nama, input] of [
  ["persen 0", { persen_diskon: 0 }],
  ["persen 91", { persen_diskon: 91 }],
  ["persen pecahan", { persen_diskon: 20.5 }],
  ["min negatif", { min_belanja: -1 }],
  ["maks 0", { maks_diskon: 0 }],
  ["kuota 0", { kuota: 0 }],
  ["periode terbalik", { mulai_at: "2026-12-18T00:00:00+07:00", selesai_at: "2026-12-11T00:00:00+07:00" }],
  ["nama kosong", { nama: "  " }],
]) {
  const r = promo.validateMerchantPromoInput({
    nama: "Promo", persen_diskon: 20, min_belanja: 0, maks_diskon: null,
    mulai_at: "2026-12-11T00:00:00+07:00", selesai_at: "2026-12-18T00:00:00+07:00",
    kuota: null, aktif: true, ...input,
  });
  cek(`validasi menolak ${nama}`, Boolean(r.error), true);
}
const tanpaBatas = promo.validateMerchantPromoInput({
  nama: "Promo", persen_diskon: 10,
  mulai_at: "2026-12-11T00:00:00+07:00", selesai_at: "2026-12-18T00:00:00+07:00",
});
cek("maks/kuota kosong = tanpa batas, min 0, aktif true",
  [tanpaBatas.value?.maks_diskon, tanpaBatas.value?.kuota, tanpaBatas.value?.min_belanja, tanpaBatas.value?.aktif],
  [null, null, 0, true]);

// ---------- rumus diskon + patokan uang ----------
cek("diskon 50.000 x 20% maks 8.000", promo.merchantPromoDiscount(promoRow(), 50000), 8000);
cek("diskon tanpa maks", promo.merchantPromoDiscount(promoRow({ maks_diskon: null }), 50000), 10000);
cek("min belanja tidak tercapai", promo.merchantPromoDiscount(promoRow({ min_belanja: 60000 }), 50000), 0);
cek("min belanja tepat tercapai", promo.merchantPromoDiscount(promoRow({ min_belanja: 50000 }), 50000), 8000);
cek("diskon tidak melebihi total", promo.merchantPromoDiscount(promoRow({ persen_diskon: 90, maks_diskon: null }), 1000), 900);

const dibayar = 50000 - promo.merchantPromoDiscount(promoRow(), 50000);
const money = merchantMoneySnapshot({ foodTotal: dibayar, commissionPercent: 10 });
cek("patokan: dibayar/komisi/bersih", [dibayar, money.commissionAmount, money.netAmount], [42000, 4200, 37800]);

// Gabung voucher ongkir Rp5.000: ongkir 12.000 -> 7.000, jasa 2.000,
// makanan sesudah diskon warung 42.000, total pelanggan 51.000.
// Komisi merchant tetap dari 42.000; driver tetap 95% ongkir penuh.
const split = splitFoodOrderMoney({
  foodTotal: 42000,
  commissionPct: 10,
  fullFare: 12000,
  totalFare: 51000,
  appFee: 2000,
  driverCommissionPct: 5,
});
cek("gabung voucher ongkir: komisi/bersih/driver",
  [split.merchantCommission, split.merchantNet, split.driverShare],
  [4200, 37800, 11400]);
cek("gabung voucher ongkir: identitas Saldo = total pelanggan",
  split.saldoCreditsTotal, 51000);
cek("gabung voucher ongkir: potongan Tunai driver",
  split.cashDeductions, 1800);

// ---------- berlaku / kedaluwarsa / terbaik ----------
cek("promo berjalan", promo.isMerchantPromoLive(promoRow(), NOW), true);
cek("promo kedaluwarsa", promo.isMerchantPromoLive(
  promoRow({ selesai_at: "2026-12-11T11:59:59+07:00" }), NOW), false);
cek("selesai inklusif tepat pada waktunya", promo.isMerchantPromoLive(
  promoRow({ selesai_at: NOW.toISOString() }), NOW), true);
cek("promo nonaktif", promo.isMerchantPromoLive(promoRow({ aktif: false }), NOW), false);
cek("kuota habis tidak berlaku", promo.isMerchantPromoLive(
  promoRow({ kuota: 5, kuota_terpakai: 5 }), NOW), false);
cek("status kedaluwarsa", promo.merchantPromoStatus(
  promoRow({ selesai_at: "2026-12-01T00:00:00+07:00" }), NOW), "KEDALUWARSA");
cek("status kuota habis", promo.merchantPromoStatus(
  promoRow({ kuota: 1, kuota_terpakai: 1 }), NOW), "KUOTA_HABIS");

const kecil = promoRow({ id: "33333333-3333-3333-3333-333333333333", nama: "10%", persen_diskon: 10, maks_diskon: null });
const besarMin = promoRow({ id: "44444444-4444-4444-4444-444444444444", nama: "50% min 100rb", persen_diskon: 50, maks_diskon: null, min_belanja: 100000 });
const kedaluwarsa = promoRow({ id: "55555555-5555-5555-5555-555555555555", nama: "90% lewat", persen_diskon: 90, maks_diskon: null, selesai_at: "2026-12-01T00:00:00+07:00" });
const best = promo.pickBestMerchantPromo([kecil, promoRow(), besarMin, kedaluwarsa], 50000, NOW);
cek("promo terbaik otomatis (20% maks 8.000 > 10%)",
  [best?.promo?.id, best?.discount], [PROMO_ID, 8000]);
cek("tidak ada promo memenuhi min",
  promo.pickBestMerchantPromo([besarMin], 50000, NOW), null);

// ---------- serialisasi ----------
const pub = promo.serializePublicMerchantPromo(promoRow({ kuota: 10, kuota_terpakai: 3 }));
cek("publik tanpa kuota", ["kuota" in pub, "kuota_terpakai" in pub, pub.persen_diskon], [false, false, 20]);
const portal = promo.serializeMerchantPromo(promoRow({ kuota: 10, kuota_terpakai: 3 }), { now: NOW });
cek("portal kuota sisa + status", [portal.kuota_sisa, portal.status_promo], [7, "BERJALAN"]);

// ---------- fake DB: klaim kuota + batal kembali sekali ----------
function fakeDb({ tableExists = true } = {}) {
  const promos = new Map();
  const orders = new Map();
  const queryFn = async (text, params = []) => {
    const marker = (text.match(/\/\*mpromo:([a-z-]+)\*\//) || [])[1];
    if (text.includes("to_regclass")) {
      const tbl = text.includes("tinulung_merchant_promos") && tableExists
        ? "tinulung_merchant_promos" : null;
      return { rows: [{ tbl }], rowCount: 1 };
    }
    switch (marker) {
      case "by-id": {
        const row = promos.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      case "live-list": {
        const [ids, at] = params;
        const rows = [...promos.values()].filter((r) =>
          ids.includes(r.merchant_id) && r.aktif === true &&
          new Date(r.mulai_at) <= new Date(at) &&
          new Date(r.selesai_at) >= new Date(at) &&
          (r.kuota == null || r.kuota_terpakai < r.kuota));
        return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
      }
      case "claim": {
        const [id, at] = params;
        const row = promos.get(id);
        if (!row || row.aktif !== true ||
            new Date(row.mulai_at) > new Date(at) ||
            new Date(row.selesai_at) < new Date(at) ||
            (row.kuota != null && row.kuota_terpakai >= row.kuota)) {
          return { rows: [], rowCount: 0 };
        }
        row.kuota_terpakai += 1;
        return { rows: [{ ...row }], rowCount: 1 };
      }
      case "release-mark": {
        const order = orders.get(params[0]);
        if (!order || order.merchant_promo_id !== params[1] ||
            order.merchant_promo_quota_released_at) {
          return { rows: [], rowCount: 0 };
        }
        order.merchant_promo_quota_released_at = new Date().toISOString();
        return { rows: [{ merchant_promo_id: params[1] }], rowCount: 1 };
      }
      case "release-quota": {
        const row = promos.get(params[0]);
        if (row) row.kuota_terpakai = Math.max(row.kuota_terpakai - 1, 0);
        return { rows: [], rowCount: row ? 1 : 0 };
      }
      default:
        break;
    }
    if (text.includes("UPDATE tinulung_orders") && text.includes("CANCELLED")) {
      const order = orders.get(params[0]);
      if (order) order.status = "CANCELLED";
      return { rows: [{ ...(order || { id: params[0] }), status: "CANCELLED" }], rowCount: 1 };
    }
    if (text.includes("FROM tinulung_ledger_entries WHERE idempotency_key")) {
      return { rows: [], rowCount: 0 };
    }
    if (text.includes("INSERT INTO tinulung_order_state_logs")) {
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`query tak dikenal di fake db: ${text.slice(0, 90)}`);
  };
  return { promos, orders, queryFn, client: { query: queryFn } };
}

const db = fakeDb();
db.promos.set(PROMO_ID, promoRow({ kuota: 1 }));
const claimed = await promo.claimMerchantPromoQuota(db.queryFn, PROMO_ID, NOW);
cek("klaim kuota pertama", [Boolean(claimed), db.promos.get(PROMO_ID).kuota_terpakai], [true, 1]);
const claimedAgain = await promo.claimMerchantPromoQuota(db.queryFn, PROMO_ID, NOW);
cek("kuota habis: klaim kedua ditolak (409 di route)",
  [claimedAgain, db.promos.get(PROMO_ID).kuota_terpakai], [null, 1]);

const expiredId = "66666666-6666-6666-6666-666666666666";
db.promos.set(expiredId, promoRow({ id: expiredId, selesai_at: "2026-12-01T00:00:00+07:00" }));
cek("klaim promo kedaluwarsa ditolak",
  await promo.claimMerchantPromoQuota(db.queryFn, expiredId, NOW), null);

// Order berpromo lalu batal: kuota kembali tepat sekali.
const order = {
  id: "order-promo-1",
  customer_id: "cust-1",
  service_type: "T-Food",
  payment_method: "Tunai",
  status: "SEARCHING",
  total_fare: 56000,
  merchant_id: MERCHANT,
  merchant_status: "PENDING",
  merchant_food_total: 42000,
  merchant_food_total_before_discount: 50000,
  merchant_discount_amount: 8000,
  merchant_promo_id: PROMO_ID,
  merchant_promo_quota_released_at: null,
  merchant_commission_percent: 10,
  merchant_commission_amount: 4200,
  merchant_net_amount: 37800,
  fare_snapshot: {
    total: 12000,
    app_fee: 2000,
    food_order: {
      merchant_id: MERCHANT,
      merchant_nama: "Warung Uji",
      items: [],
      total: 42000,
      total_before_discount: 50000,
      merchant_promo: promo.merchantPromoSnapshot(promoRow(), 8000),
      commission_percent: 10,
      commission_amount: 4200,
      net_amount: 37800,
    },
    promo: null,
  },
};
db.orders.set(order.id, { ...order });
const cancelled = await cancelOrderInTx(db.client, order, { id: "cust-1", role: "CUSTOMER" });
cek("batal: kuota kembali", [cancelled.merchant_promo_released, db.promos.get(PROMO_ID).kuota_terpakai], [true, 0]);
const releasedAgain = await promo.releaseMerchantPromoQuotaForOrder(db.queryFn, order);
cek("batal/retry ganda: kuota tidak kembali dua kali",
  [releasedAgain, db.promos.get(PROMO_ID).kuota_terpakai], [false, 0]);
const reclaimed = await promo.claimMerchantPromoQuota(db.queryFn, PROMO_ID, NOW);
cek("kuota hasil kembali bisa diklaim order berikutnya",
  [Boolean(reclaimed), db.promos.get(PROMO_ID).kuota_terpakai], [true, 1]);

// Daftar publik live: kedaluwarsa + kuota habis tersaring.
const live = await promo.listLiveMerchantPromosByMerchantIds(db.queryFn, [MERCHANT], NOW);
cek("daftar live menyaring kedaluwarsa/kuota habis",
  (live.get(MERCHANT) || []).map((r) => r.id), []);
const noTable = fakeDb({ tableExists: false });
const liveNoTable = await promo.listLiveMerchantPromosByMerchantIds(noTable.queryFn, [MERCHANT], NOW);
cek("migrasi 040 belum ada: katalog publik tetap jalan",
  liveNoTable.size, 0);

// ---------- snapshot order: uang + serialisasi pelanggan ----------
const om = orderMerchantMoney(order);
cek("orderMerchantMoney kolom 040",
  [om.foodTotal, om.foodTotalBeforeDiscount, om.discountAmount, om.promoId, om.commissionAmount, om.netAmount],
  [42000, 50000, 8000, PROMO_ID, 4200, 37800]);
const omSnap = orderMerchantMoney({
  merchant_id: MERCHANT,
  fare_snapshot: order.fare_snapshot,
});
cek("orderMerchantMoney cadangan snapshot",
  [omSnap.foodTotal, omSnap.foodTotalBeforeDiscount, omSnap.discountAmount],
  [42000, 50000, 8000]);

const pubOrder = serializeOrder(order);
cek("serializeOrder: sesudah/sebelum/diskon warung",
  [pubOrder.food_total, pubOrder.food_total_before_discount, pubOrder.merchant_discount_amount],
  [42000, 50000, 8000]);
cek("serializeOrder: promo publik tanpa komisi",
  [pubOrder.food_order.merchant_promo.nama,
   pubOrder.food_order.merchant_promo.discount_amount,
   "commission_amount" in pubOrder.food_order,
   "net_amount" in pubOrder.food_order],
  ["Diskon akhir pekan", 8000, false, false]);
cek("serializeOrder: ride_fare tanpa makanan",
  pubOrder.ride_fare, 12000);

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
