// Uji lokal sweep SEARCHING + gerbang saldo dispatch (temuan
// kritis 1-2) — tanpa DB. Jalankan: node scripts/test-searching-sweep.mjs
// Fake client meniru query yang dipakai sweepSearchingOrders,
// offerNextCandidate (termasuk NOT EXISTS attempts + snapshot
// saldo), dan cancelOrderInTx (refund/voucher/state log).
// DATABASE_URL dikosongkan supaya getCommissionPercent jatuh ke
// fallback tarif (motor 5%: tarif penuh 16.250 -> potongan 812).
delete process.env.DATABASE_URL;

const dispatch = await import("../app/lib/tinulung-dispatch.js");
const sweep = await import("../app/lib/tinulung-searching-sweep.js");
const helpers = await import("../app/lib/tinulung-helpers.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---------- konstanta + keputusan murni ----------
cek("SEARCHING_TIMEOUT_MINUTES = 10", dispatch.SEARCHING_TIMEOUT_MINUTES, 10);
cek("sweep re-export konstanta sama", sweep.SEARCHING_TIMEOUT_MINUTES, 10);
cek("alasan batal NO_DRIVER", sweep.NO_DRIVER_CANCEL_REASON, "NO_DRIVER");
cek(
  "catatan batal jujur",
  sweep.NO_DRIVER_CANCEL_NOTE,
  "Tidak ada driver yang tersedia. Order dibatalkan otomatis; saldo dikembalikan penuh bila sudah dibayar.",
);
cek("throttle sweep 20 detik", sweep.SEARCHING_SWEEP_THROTTLE_MS, 20_000);

const t0 = new Date("2026-12-12T12:00:00.000Z");
const menit = (n) => new Date(t0.getTime() + n * 60_000);
cek("9:59 searching -> reoffer",
  sweep.searchingTimeoutDecision(t0, new Date(t0.getTime() + 599_000)).action, "reoffer");
cek("tepat 10:00 searching -> cancel",
  sweep.searchingTimeoutDecision(t0, menit(10)).action, "cancel");
cek("11 menit searching -> cancel",
  sweep.searchingTimeoutDecision(t0, menit(11)).action, "cancel");
cek("searching_since tidak diketahui -> reoffer (jangan batal)",
  sweep.searchingTimeoutDecision(null, menit(60)).action, "reoffer");
cek("searching_since tidak sah -> reoffer",
  sweep.searchingTimeoutDecision("bukan-tanggal", menit(60)).action, "reoffer");
cek("sisa waktu 4 menit pada menit ke-6",
  sweep.searchingTimeoutDecision(t0, menit(6)).remaining_ms, 240_000);

cek("merchant null bisa dispatch", sweep.isDispatchableMerchantStatus(null), true);
cek("merchant READY bisa dispatch", sweep.isDispatchableMerchantStatus("READY"), true);
for (const s of ["PENDING", "ACCEPTED", "PREPARING", "REJECTED", "EXPIRED"]) {
  cek(`merchant ${s} tidak dispatch`, sweep.isDispatchableMerchantStatus(s), false);
}

// ---------- serializeOrder cancel_reason ----------
cek("serializeOrder menyertakan cancel_reason",
  helpers.serializeOrder({ id: "o1", status: "CANCELLED", cancel_reason: "NO_DRIVER" }).cancel_reason,
  "NO_DRIVER");
cek("serializeOrder cancel_reason null bila tidak ada",
  helpers.serializeOrder({ id: "o1", status: "SEARCHING" }).cancel_reason, null);

// ---------- fake client ----------
const nowMs = Date.now();
const agoMin = (n) => new Date(nowMs - n * 60_000).toISOString();
const PICKUP = { pickup_lat: -7.6298, pickup_lng: 111.5239 };
const fareSnap = { total: 16250, app_fee: 2000 };

function orderRow(id, extra = {}) {
  return {
    id,
    customer_id: "cust-1",
    service_type: "T-Bike",
    variant: "Ojek Motor",
    ...PICKUP,
    total_fare: 18250,
    fare_snapshot: fareSnap,
    payment_method: "Tunai",
    status: "SEARCHING",
    merchant_status: null,
    merchant_promo_id: null,
    goods_estimate: 0,
    version: 1,
    created_at: agoMin(30),
    updated_at: agoMin(30),
    ...extra,
  };
}
function driverRow(id, latOffset) {
  return {
    id,
    name: `Driver ${id}`,
    vehicle_type: "MOTOR",
    vehicle_brand: "Honda",
    vehicle_plate: "AE 1 AA",
    vehicle_category: "standard",
    last_lat: PICKUP.pickup_lat + latOffset,
    last_lng: PICKUP.pickup_lng,
    last_location_at: new Date(nowMs).toISOString(),
    last_idle_at: agoMin(5),
  };
}

const db = {
  orders: [
    // Lewat batas: SEARCHING sejak 11 menit lalu, bayar Saldo.
    orderRow("cancel-1", { payment_method: "Saldo" }),
    // Belum lewat: dibuat 30 menit lalu tapi baru SEARCHING 2 menit
    // lalu (log menang atas created_at).
    orderRow("reoffer-1"),
    // Kembali SEARCHING 1 menit lalu sesudah driver batal: jam
    // mulai ulang, tidak boleh dibatalkan; jemput jauh dari driver.
    orderRow("requeue-1", { pickup_lat: PICKUP.pickup_lat + 1 }),
    // T-Food masih dimasak: bukan urusan sweep driver.
    orderRow("food-prep", { merchant_status: "PREPARING" }),
    // Tawaran masih hidup: tidak disentuh walau SEARCHING lama.
    orderRow("live-offer"),
    // Sudah diterima driver: tidak pernah terbatalkan sweep.
    orderRow("assigned-1", { status: "ASSIGNED", driver_id: "driver-rich" }),
  ],
  stateLogs: [
    { order_id: "cancel-1", to_status: "SEARCHING", created_at: agoMin(11) },
    { order_id: "reoffer-1", to_status: "SEARCHING", created_at: agoMin(2) },
    { order_id: "requeue-1", to_status: "SEARCHING", created_at: agoMin(25) },
    { order_id: "requeue-1", to_status: "SEARCHING", created_at: agoMin(1) },
    { order_id: "food-prep", to_status: "SEARCHING", created_at: agoMin(30) },
    { order_id: "live-offer", to_status: "SEARCHING", created_at: agoMin(30) },
    { order_id: "assigned-1", to_status: "SEARCHING", created_at: agoMin(30) },
  ],
  attempts: [
    { id: "att-stale", order_id: "cancel-1", driver_id: "driver-old", status: "OFFERED",
      offered_at: agoMin(1), expires_at: new Date(nowMs - 30_000).toISOString() },
    { id: "att-live", order_id: "live-offer", driver_id: "driver-rich", status: "OFFERED",
      offered_at: agoMin(0), expires_at: new Date(nowMs + 20_000).toISOString() },
  ],
  drivers: [
    driverRow("driver-poor", 0), // terdekat, saldo 0 -> tersaring
    driverRow("driver-rich", 0.005), // dompet cukup
    driverRow("driver-bonus", 0.01), // bonus pas 812 = potongan
  ],
  ledger: [
    { account: "CUSTOMER_WALLET:cust-1", debit: 18250, credit: 0, idempotency_key: "pay:cancel-1" },
    { account: "PLATFORM_HOLD", debit: 0, credit: 18250, idempotency_key: "pay:cancel-1:hold" },
    { account: "DRIVER_PAYABLE:driver-rich", debit: 0, credit: 100000, idempotency_key: "seed-rich" },
    { account: "DRIVER_BONUS:driver-bonus", debit: 0, credit: 812, idempotency_key: "seed-bonus" },
  ],
  payouts: [],
  promoRedemptions: [{ order_id: "cancel-1" }],
  queries: [],
};
let attemptSeq = 0;

const client = {
  async query(text, params = []) {
    db.queries.push(text);
    const s = text.replace(/\s+/g, " ");
    if (/^(SAVEPOINT|RELEASE SAVEPOINT|ROLLBACK TO SAVEPOINT)/.test(s.trim())) {
      return { rows: [], rowCount: 0 };
    }
    if (s.includes("AS searching_since")) {
      const [limit, excluded] = params;
      const rows = db.orders
        .filter((o) => o.status === "SEARCHING")
        .filter((o) => o.merchant_status == null || o.merchant_status === "READY")
        .filter((o) => !excluded || !excluded.includes(o.id))
        .filter((o) => !db.attempts.some((a) =>
          a.order_id === o.id && a.status === "OFFERED" &&
          new Date(a.expires_at).getTime() > Date.now()))
        .map((o) => {
          const logs = db.stateLogs
            .filter((l) => l.order_id === o.id && l.to_status === "SEARCHING")
            .map((l) => l.created_at)
            .sort();
          return { ...o, searching_since: logs.at(-1) ?? o.created_at };
        })
        .sort((a, b) => String(a.searching_since).localeCompare(String(b.searching_since)))
        .slice(0, limit);
      return { rows, rowCount: rows.length };
    }
    if (s.includes("UPDATE tinulung_drivers")) return { rows: [], rowCount: 0 };
    if (s.includes("UPDATE tinulung_dispatch_attempts")) {
      let n = 0;
      for (const a of db.attempts) {
        if (a.order_id !== params[0] || a.status !== "OFFERED") continue;
        if (s.includes("COALESCE(a.expires_at") || s.includes("COALESCE(expires_at")) {
          if (new Date(a.expires_at).getTime() >= Date.now()) continue;
        }
        a.status = "TIMEOUT";
        n += 1;
      }
      return { rows: [], rowCount: n };
    }
    if (s.includes("INSERT INTO tinulung_dispatch_attempts")) {
      attemptSeq += 1;
      const row = {
        id: `att-${attemptSeq}`, order_id: params[0], driver_id: params[1],
        status: "OFFERED", offered_at: new Date().toISOString(), expires_at: params[2],
      };
      db.attempts.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes("FROM tinulung_drivers d")) {
      // NOT EXISTS attempts: yang pernah ditawari order ini keluar.
      const rows = db.drivers.filter((d) =>
        !db.attempts.some((a) => a.order_id === params[0] && a.driver_id === d.id));
      return { rows, rowCount: rows.length };
    }
    if (s.includes("to_regclass")) {
      const tbl = s.includes("tinulung_promo_redemptions")
        ? "tinulung_promo_redemptions" : "tinulung_driver_payouts";
      return { rows: [{ tbl }], rowCount: 1 };
    }
    if (s.includes("FROM tinulung_driver_payouts")) {
      const rows = db.payouts.filter((p) => p.driver_id === params[0] && p.status === "REQUESTED");
      return {
        rows: [{ reserve: rows.reduce((sum, p) => sum + p.amount, 0), active_count: rows.length }],
        rowCount: 1,
      };
    }
    if (s.includes("SUM(credit - debit)")) {
      const balance = db.ledger
        .filter((e) => e.account === params[0])
        .reduce((sum, e) => sum + e.credit - e.debit, 0);
      return { rows: [{ balance }], rowCount: 1 };
    }
    if (s.includes("SELECT 1 FROM tinulung_ledger_entries")) {
      const found = db.ledger.some((e) => e.idempotency_key === params[0]);
      return { rows: found ? [{ "?column?": 1 }] : [], rowCount: found ? 1 : 0 };
    }
    if (s.includes("INSERT INTO tinulung_ledger_entries")) {
      const [account, entry_type, ref_type, ref_id, debit, credit, key, description] = params;
      if (key && db.ledger.some((e) => e.idempotency_key === key)) {
        return { rows: [], rowCount: 0 };
      }
      const row = { account, entry_type, ref_type, ref_id, debit, credit, idempotency_key: key, description };
      db.ledger.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes("UPDATE tinulung_orders") && s.includes("status = 'CANCELLED'")) {
      const o = db.orders.find((x) => x.id === params[0]);
      if (!o || o.status !== params[1]) return { rows: [], rowCount: 0 };
      o.status = "CANCELLED";
      o.cancelled_at = new Date().toISOString();
      o.cancel_reason = params[2] ?? o.cancel_reason ?? null;
      o.version += 1;
      return { rows: [{ ...o }], rowCount: 1 };
    }
    if (s.includes("DELETE FROM tinulung_promo_redemptions")) {
      const before = db.promoRedemptions.length;
      db.promoRedemptions = db.promoRedemptions.filter((r) => r.order_id !== params[0]);
      return { rows: [], rowCount: before - db.promoRedemptions.length };
    }
    if (s.includes("INSERT INTO tinulung_order_state_logs")) {
      db.stateLogs.push({
        order_id: params[0], from_status: params[1], to_status: params[2],
        changed_by: params[3], changed_by_role: params[4], note: params[5],
        created_at: new Date().toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`query tak dikenal fake client: ${s.slice(0, 120)}`);
  },
};

const byId = (id) => db.orders.find((o) => o.id === id);

// ---------- sweep pertama ----------
const first = await sweep.sweepSearchingOrders(client, { limit: 50 });
cek("sweep1: 1 order dibatalkan", first.cancelled.map((c) => c.order.id), ["cancel-1"]);
cek("sweep1: refund tercatat", first.cancelled[0]?.refunded, true);
cek("sweep1: voucher kembali", first.cancelled[0]?.promo_released, true);
cek("sweep1: cancel_reason NO_DRIVER", byId("cancel-1").cancel_reason, "NO_DRIVER");
cek("sweep1: status CANCELLED", byId("cancel-1").status, "CANCELLED");
cek("sweep1: tawaran basi jadi TIMEOUT",
  db.attempts.find((a) => a.id === "att-stale").status, "TIMEOUT");
cek("sweep1: refund penuh ke dompet pelanggan",
  db.ledger.filter((e) => e.idempotency_key === "refund:cancel-1").map((e) => e.credit), [18250]);
const cancelLog = db.stateLogs.find((l) => l.order_id === "cancel-1" && l.to_status === "CANCELLED");
cek("sweep1: log batal actor SYSTEM + catatan jujur",
  [cancelLog?.changed_by_role, cancelLog?.note], ["SYSTEM", sweep.NO_DRIVER_CANCEL_NOTE]);

cek("sweep1: 1 tawaran ulang", first.reoffered.map((r) => r.order.id), ["reoffer-1"]);
cek("sweep1: driver saldo kurang dilewati, yang cukup ditawari",
  first.reoffered[0]?.offer.driver.id, "driver-rich");
cek("sweep1: driver-poor tidak punya attempt",
  db.attempts.some((a) => a.driver_id === "driver-poor"), false);
cek("sweep1: requeue tidak dibatalkan (jam mulai ulang)",
  byId("requeue-1").status, "SEARCHING");
cek("sweep1: T-Food PREPARING tidak disentuh", byId("food-prep").status, "SEARCHING");
cek("sweep1: tawaran hidup tidak disentuh", byId("live-offer").status, "SEARCHING");
cek("sweep1: order ASSIGNED tidak disentuh", byId("assigned-1").status, "ASSIGNED");

// SQL sweep memuat penjaga yang dijanjikan (fake meniru semantiknya).
const sweepSql = db.queries.find((q) => q.includes("AS searching_since")) ?? "";
cek("SQL sweep: merchant NULL/READY saja",
  sweepSql.includes("o.merchant_status IS NULL OR o.merchant_status = 'READY'"), true);
cek("SQL sweep: tanpa tawaran OFFERED hidup",
  /NOT EXISTS[\s\S]*status = 'OFFERED'/.test(sweepSql), true);
cek("SQL sweep: FOR UPDATE SKIP LOCKED",
  sweepSql.includes("FOR UPDATE OF o SKIP LOCKED"), true);
cek("SQL sweep: searching_since dari log SEARCHING terakhir",
  /MAX\(l\.created_at\)[\s\S]*to_status = 'SEARCHING'/.test(sweepSql), true);
const eligibleSql = db.queries.find((q) => q.includes("FROM tinulung_drivers d")) ?? "";
cek("SQL kandidat: yang pernah ditawari tidak diulang",
  /NOT EXISTS[\s\S]*tinulung_dispatch_attempts a[\s\S]*a\.driver_id = d\.id/.test(eligibleSql), true);

// ---------- sweep kedua: idempoten, tidak dobel refund ----------
const second = await sweep.sweepSearchingOrders(client, { limit: 50 });
cek("sweep2: tidak ada batal baru", second.cancelled.length, 0);
cek("sweep2: refund tetap satu", db.ledger.filter((e) => e.idempotency_key === "refund:cancel-1").length, 1);
cek("sweep2: order bertawaran hidup tidak ditawari ulang", second.reoffered.length, 0);

// ---------- tawaran timeout -> kandidat berikut ----------
for (const a of db.attempts) {
  if (a.order_id === "reoffer-1" && a.status === "OFFERED") {
    a.expires_at = new Date(Date.now() - 1000).toISOString();
  }
}
const third = await sweep.sweepSearchingOrders(client, { limit: 50 });
cek("sweep3: tawaran lanjut ke driver bonus pas-pasan (812)",
  third.reoffered.map((r) => r.offer.driver.id), ["driver-bonus"]);
cek("sweep3: driver-rich tidak ditawari dua kali",
  db.attempts.filter((a) => a.order_id === "reoffer-1" && a.driver_id === "driver-rich").length, 1);

// Driver-poor top up -> sweep berikutnya boleh menawarinya
// (sebelumnya tersaring saldo, belum pernah punya attempt).
for (const a of db.attempts) {
  if (a.order_id === "reoffer-1" && a.status === "OFFERED") {
    a.expires_at = new Date(Date.now() - 1000).toISOString();
  }
}
db.ledger.push({ account: "DRIVER_PAYABLE:driver-poor", debit: 0, credit: 5000, idempotency_key: "topup-poor" });
const fourth = await sweep.sweepSearchingOrders(client, { limit: 50 });
cek("sweep4: sesudah top up driver terdekat ditawari",
  fourth.reoffered.map((r) => r.offer.driver.id), ["driver-poor"]);

// Reserve payout mengurangi saldo efektif di gerbang tawaran:
// dompet 100.000 tapi REQUESTED 99.500 -> efektif 500 < 812.
// (Saldo driver-poor dikosongkan lagi supaya tidak menang jarak.)
db.ledger.push({ account: "DRIVER_PAYABLE:driver-poor", debit: 5000, credit: 0, idempotency_key: "drain-poor" });
db.payouts.push({ driver_id: "driver-rich", amount: 99500, status: "REQUESTED" });
const reserveOrder = orderRow("reserve-1", { created_at: agoMin(1) });
db.orders.push(reserveOrder);
db.stateLogs.push({ order_id: "reserve-1", to_status: "SEARCHING", created_at: agoMin(1) });
const reserveOffer = await dispatch.offerNextCandidate(client, reserveOrder);
cek("reserve payout: driver-rich tersaring, bonus yang ditawari",
  reserveOffer?.driver.id, "driver-bonus");

// ---------- maybeSweepSearching: throttle + error ditelan ----------
const realError = console.error;
let errorLogs = 0;
console.error = () => { errorLogs += 1; };
try {
  const a = await sweep.maybeSweepSearching(); // DB tidak dikonfigurasi -> null, tidak melempar
  const b = await sweep.maybeSweepSearching(); // ter-throttle -> null
  cek("maybeSweepSearching gagal DB -> null (ditelan)", a, null);
  cek("maybeSweepSearching kedua ter-throttle -> null", b, null);
  cek("maybeSweepSearching error tercatat di console", errorLogs >= 1, true);
} finally {
  console.error = realError;
}

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
