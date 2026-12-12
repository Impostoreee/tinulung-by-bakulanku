// Uji temuan audit 6, 9, 10, 11 — tanpa DB sungguhan, tanpa OTP
// sungguhan, tanpa uang sungguhan. Jalankan:
//   node scripts/test-audit-6-9-10-11.mjs
// 6  Balapan dua debit Saldo pelanggan bersamaan tidak minus
//    (fake ledger + mutex advisory; jendela balapan dibuka dengan
//    jeda baca saldo — tanpa kunci bersama kedua debit lolos).
// 9  Batas IP kirim OTP semua purpose (kebijakan 5/jam/IP +
//    struktur rute meneruskan IP ke requestOtp terpusat).
// 10 Dispatch hanya pihak berhak; driver lain ditolak.
// 11 Cancel driver = requeue SEARCHING + tawaran driver lain,
//    bukan batal + refund; kompensasi merchant T-Food tercatat.
delete process.env.DATABASE_URL;

import { readFileSync } from "node:fs";

const helpers = await import("../app/lib/tinulung-helpers.js");
const dispatch = await import("../app/lib/tinulung-dispatch.js");
const sweep = await import("../app/lib/tinulung-searching-sweep.js");
const requeue = await import("../app/lib/tinulung-driver-requeue.js");
const rateLimit = await import("../app/lib/tinulung-auth-rate-limit.js");
const otp = await import("../app/lib/tinulung-otp.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ================= 6. Balapan debit Saldo =================
// Fake ledger bersama + mutex per kunci advisory. Kunci advisory
// transaksi ditahan sampai "transaksi" pemanggil selesai (wrapper
// di bawah melepasnya, meniru commit/rollback Postgres).
const ledger = [
  { account: "CUSTOMER_WALLET:cust-uji", debit: 0, credit: 100000, idempotency_key: "seed-uji" },
];
const lockWaiters = new Map(); // key -> [resolve]
const lockHeld = new Set();
async function acquireLock(key) {
  if (!lockHeld.has(key)) {
    lockHeld.add(key);
    return;
  }
  await new Promise((resolve) => {
    const arr = lockWaiters.get(key) ?? [];
    arr.push(resolve);
    lockWaiters.set(key, arr);
  });
  // Kepemilikan diteruskan pelepas sebelumnya (lockHeld tetap).
}
function releaseLock(key) {
  const arr = lockWaiters.get(key) ?? [];
  const next = arr.shift();
  if (next) next();
  else lockHeld.delete(key);
}
function fakeWalletClient() {
  const held = [];
  return {
    held,
    async query(text, params = []) {
      const s = text.replace(/\s+/g, " ");
      if (s.includes("pg_advisory_xact_lock")) {
        await acquireLock(params[0]);
        held.push(params[0]);
        return { rows: [], rowCount: 1 };
      }
      if (s.includes("FROM tinulung_tariff_configurations")) {
        // Audit kritis 9: komisi dibaca lewat client transaksi yang sama.
        return {
          rows: [{
            service_key: params[0], base_fare: 10000, per_km_rate: 2000,
            per_minute_rate: 0, tier_threshold_km: 10, per_km_rate_after_tier: 2000,
            minimum_fare: 10000, platform_commission_percent: 5,
            surge_multiplier: 1, is_active: true,
          }],
          rowCount: 1,
        };
      }
      if (s.includes("SUM(credit - debit)")) {
        // Jeda baca: membuka jendela balapan cek-lalu-debit.
        await new Promise((r) => setTimeout(r, 10));
        const balance = ledger
          .filter((e) => e.account === params[0])
          .reduce((sum, e) => sum + e.credit - e.debit, 0);
        return { rows: [{ balance }], rowCount: 1 };
      }
      if (s.includes("INSERT INTO tinulung_ledger_entries")) {
        const [account, , , , debit, credit, key] = params;
        if (key && ledger.some((e) => e.idempotency_key === key)) {
          return { rows: [], rowCount: 0 };
        }
        const row = { account, debit, credit, idempotency_key: key };
        ledger.push(row);
        return { rows: [row], rowCount: 1 };
      }
      throw new Error(`query tak dikenal: ${s.slice(0, 100)}`);
    },
    releaseAll() {
      for (const key of held.splice(0)) releaseLock(key);
    },
  };
}
async function inFakeTx(fn) {
  const client = fakeWalletClient();
  try {
    return await fn(client);
  } finally {
    client.releaseAll();
  }
}

// Saldo Rp100.000, dua order Saldo Rp80.000 bersamaan: tepat satu
// lolos, satu INSUFFICIENT_BALANCE, saldo akhir Rp20.000 (tidak minus).
const hasilBalapan = await Promise.allSettled([
  inFakeTx((c) => helpers.chargeOrderAtBooking(c, { id: "uji-order-1" }, "cust-uji", 80000)),
  inFakeTx((c) => helpers.chargeOrderAtBooking(c, { id: "uji-order-2" }, "cust-uji", 80000)),
]);
cek("6: tepat satu debit balapan lolos",
  hasilBalapan.filter((r) => r.status === "fulfilled").length, 1);
cek("6: debit kalah ditolak INSUFFICIENT_BALANCE",
  hasilBalapan.filter((r) => r.status === "rejected").map((r) => r.reason.code),
  ["INSUFFICIENT_BALANCE"]);
const saldoAkhir = ledger
  .filter((e) => e.account === "CUSTOMER_WALLET:cust-uji")
  .reduce((sum, e) => sum + e.credit - e.debit, 0);
cek("6: saldo akhir tidak minus (20.000)", saldoAkhir, 20000);
cek("6: kunci Saldo pelanggan seragam",
  helpers.customerWalletLockKey("cust-uji"), "tinulung:customer-wallet:cust-uji");
// Semua jalur debit CUSTOMER_WALLET memakai kunci yang sama.
for (const [nama, file] of [
  ["order (chargeOrderAtBooking)", "app/lib/tinulung-helpers.js"],
  ["tip ratings", "app/api/tinulung/ratings/route.js"],
  ["tip gateway-tips PAY_BALANCE", "app/api/tinulung/gateway-tips/resolve/route.js"],
  ["admin tandai penarikan PAID", "app/api/tinulung/admin/customer-payouts/[id]/review/route.js"],
]) {
  cek(`6: jalur ${nama} mengunci Saldo pelanggan`,
    src(file).includes("lockCustomerWallet"), true);
}
const payoutRoute = src("app/api/tinulung/admin/customer-payouts/[id]/review/route.js");
cek("6: admin PAID kunci sebelum cek saldo, kurang = 409 INSUFFICIENT",
  payoutRoute.indexOf("lockCustomerWallet") < payoutRoute.indexOf("CUSTOMER_PAYOUT_INSUFFICIENT") &&
    payoutRoute.includes('"INSUFFICIENT"'),
  true);

// ================= 9. Batas IP OTP =================
cek("9: purpose OTP lengkap", otp.OTP_PURPOSES,
  ["LOGIN", "PASSWORD_RESET", "PHONE_CHANGE", "EMAIL_CHANGE", "REGISTRATION"]);
const otpPolicy = rateLimit.RATE_LIMIT_POLICIES["otp-send"];
cek("9: kebijakan otp-send 5/jam/IP -> permintaan ke-6 ditolak (kunci 60 menit)",
  [otpPolicy.ip.threshold, rateLimit.lockMinutesFor(4, otpPolicy.ip),
   rateLimit.lockMinutesFor(5, otpPolicy.ip)],
  [5, 0, 60]);
const emailPolicy = rateLimit.RATE_LIMIT_POLICIES["email-code-send"];
cek("9: kebijakan email-code-send 5/jam/IP (ember terpisah)",
  [emailPolicy.ip.threshold, rateLimit.lockMinutesFor(5, emailPolicy.ip)], [5, 60]);
// IP klien dari header platform; x-forwarded-for entri terakhir.
const req = (headers) => ({ headers: new Headers(headers) });
cek("9: clientIp utamakan x-vercel-forwarded-for",
  rateLimit.clientIp(req({ "x-vercel-forwarded-for": "1.2.3.4, 5.6.7.8" })), "1.2.3.4");
cek("9: clientIp x-forwarded-for ambil entri terakhir",
  rateLimit.clientIp(req({ "x-forwarded-for": "9.9.9.9, 1.2.3.4" })), "1.2.3.4");
// Pemeriksaan terpusat di requestOtp sebelum kirim, semua rute
// meneruskan IP (login, pendaftaran, reset, ganti nomor/email).
const otpSrc = src("app/lib/tinulung-otp.js");
const reqOtp = otpSrc.slice(otpSrc.indexOf("export async function requestOtp"));
cek("9: requestOtp periksa + catat batas IP sebelum sendOtp",
  reqOtp.indexOf("checkOtpSendRateLimit") < reqOtp.indexOf("recordOtpSendAttempt") &&
    reqOtp.indexOf("recordOtpSendAttempt") < reqOtp.indexOf("sendOtp"),
  true);
cek("9: requestOtp kena batas IP = 429 RATE_LIMITED + retryAfter",
  reqOtp.includes('"RATE_LIMITED"') && reqOtp.includes("err.retryAfter"), true);
for (const file of [
  "app/api/tinulung/auth/otp/request/route.js",
  "app/api/tinulung/auth/otp/registration/request/route.js",
  "app/api/tinulung/auth/password-reset/request/route.js",
  "app/api/tinulung/auth/me/phone-otp/route.js",
  "app/api/tinulung/drivers/me/phone-otp/route.js",
  "app/api/tinulung/drivers/me/email-otp/route.js",
  "app/api/tinulung/drivers/me/password-otp/route.js",
  "app/api/tinulung/auth/password-reset/email/request/route.js",
  "app/api/tinulung/drivers/me/email-verify/route.js",
]) {
  cek(`9: ${file.split("/").slice(-2).join("/")} meneruskan clientIp`,
    src(file).includes("clientIp(request)"), true);
}
// Hash IP: kunci penghitung tidak menyimpan IP mentah.
const rlSrc = src("app/lib/tinulung-auth-rate-limit.js");
cek("9: kunci rate limit di-hash SHA-256",
  rlSrc.includes('createHash("sha256")') && rlSrc.includes("keyHash(scope"), true);

// ================= 10. Dispatch hanya pihak berhak =================
const orderDispatch = { id: "uji-order", customer_id: "cust-1", merchant_id: "merch-1" };
cek("10: driver lain ditolak",
  dispatch.dispatchTriggerDecision({ role: "DRIVER", userId: "user-driver-2" }, orderDispatch),
  { ok: false, reason: "FORBIDDEN" });
cek("10: driver mana pun ditolak (tanpa pengecualian)",
  dispatch.dispatchTriggerDecision({ role: "DRIVER", userId: "user-driver-1" }, orderDispatch).ok,
  false);
cek("10: pelanggan lain ditolak",
  dispatch.dispatchTriggerDecision({ role: "CUSTOMER", userId: "cust-2" }, orderDispatch).ok,
  false);
cek("10: pemilik order boleh",
  dispatch.dispatchTriggerDecision({ role: "CUSTOMER", userId: "cust-1" }, orderDispatch),
  { ok: true, reason: "ORDER_OWNER" });
cek("10: admin boleh",
  dispatch.dispatchTriggerDecision({ role: "ADMIN", userId: "admin-1" }, orderDispatch).ok, true);
cek("10: merchant outlet order boleh",
  dispatch.dispatchTriggerDecision(
    { role: "MERCHANT", userId: "user-merch", merchantAccess: { id: "merch-1" } },
    orderDispatch,
  ).ok,
  true);
cek("10: merchant outlet lain ditolak",
  dispatch.dispatchTriggerDecision(
    { role: "MERCHANT", userId: "user-merch-2", merchantAccess: null },
    orderDispatch,
  ).ok,
  false);
cek("10: tanpa sesi ditolak",
  dispatch.dispatchTriggerDecision({}, orderDispatch).ok, false);
const dispatchRoute = src("app/api/tinulung/dispatch/route.js");
cek("10: rute dispatch otorisasi sebelum expire/offer",
  dispatchRoute.indexOf("dispatchTriggerDecision") <
    dispatchRoute.indexOf("expireMerchantPending") &&
    dispatchRoute.indexOf("dispatchTriggerDecision") <
      dispatchRoute.indexOf("offerNextCandidate(client, order)"),
  true);
// Pemicu sah internal tetap langsung offerNextCandidate (tidak
// lewat endpoint): sweep, cron terjadwal, merchant READY.
for (const file of [
  "app/lib/tinulung-searching-sweep.js",
  "app/api/tinulung/cron/activate-scheduled/route.js",
  "app/api/tinulung/merchants/me/orders/[id]/action/route.js",
]) {
  cek(`10: pemicu internal ${file.split("/").at(-1)} tetap offerNextCandidate`,
    src(file).includes("offerNextCandidate"), true);
}

// ================= 11. Cancel driver = requeue =================
const nowMs = Date.now();
const PICKUP = { pickup_lat: -7.6298, pickup_lng: 111.5239 };
const db = {
  order: {
    id: "uji-food-1", customer_id: "cust-1", driver_id: "driver-batal",
    service_type: "T-Food", variant: null, ...PICKUP, total_fare: 50000,
    fare_snapshot: { total: 48000, app_fee: 2000 }, payment_method: "Saldo",
    status: "ASSIGNED", merchant_id: "merch-1", merchant_status: "READY",
    merchant_food_total: 40000, merchant_promo_id: null, goods_estimate: 0,
    version: 3,
  },
  attempts: [
    { id: "att-accepted", order_id: "uji-food-1", driver_id: "driver-batal", status: "ACCEPTED" },
  ],
  drivers: [{
    id: "driver-baru", name: "Driver Baru", vehicle_type: "MOTOR",
    vehicle_brand: "Honda", vehicle_plate: "AE 2 BB", vehicle_category: "standard",
    last_lat: PICKUP.pickup_lat + 0.002, last_lng: PICKUP.pickup_lng,
    last_location_at: new Date(nowMs).toISOString(),
    last_idle_at: new Date(nowMs - 300000).toISOString(),
  }],
  ledger: [
    { account: "CUSTOMER_WALLET:cust-1", debit: 50000, credit: 0, idempotency_key: "pay:uji-food-1" },
    { account: "DRIVER_PAYABLE:driver-baru", debit: 0, credit: 100000, idempotency_key: "seed-baru" },
  ],
  stateLogs: [],
  notifications: [],
};
let attemptSeq = 0;
const fakeClient = {
  async query(text, params = []) {
    const s = text.replace(/\s+/g, " ");
    if (/^(SAVEPOINT|RELEASE SAVEPOINT|ROLLBACK TO SAVEPOINT)/.test(s.trim())) {
      return { rows: [], rowCount: 0 };
    }
    if (s.includes("UPDATE tinulung_dispatch_attempts") && s.includes("'REJECTED'")) {
      let n = 0;
      for (const a of db.attempts) {
        if (a.order_id === params[0] && a.driver_id === params[1] && a.status === "ACCEPTED") {
          a.status = "REJECTED"; n += 1;
        }
      }
      return { rows: [], rowCount: n };
    }
    if (s.includes("UPDATE tinulung_dispatch_attempts")) {
      let n = 0;
      for (const a of db.attempts) {
        if (a.order_id === params[0] && a.status === "OFFERED") { a.status = "TIMEOUT"; n += 1; }
      }
      return { rows: [], rowCount: n };
    }
    if (s.includes("UPDATE tinulung_drivers")) return { rows: [], rowCount: 0 };
    if (s.includes("UPDATE tinulung_orders") && s.includes("status = 'SEARCHING'")) {
      const o = db.order;
      if (o.id !== params[0] || o.status !== params[1] || o.driver_id !== params[2]) {
        return { rows: [], rowCount: 0 };
      }
      o.status = "SEARCHING"; o.driver_id = null; o.version += 1;
      return { rows: [{ ...o }], rowCount: 1 };
    }
    if (s.includes("INSERT INTO tinulung_order_state_logs")) {
      db.stateLogs.push({
        order_id: params[0], from_status: params[1], to_status: params[2],
        changed_by: params[3], changed_by_role: params[4], note: params[5],
      });
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("FROM tinulung_drivers d")) {
      const rows = db.drivers.filter((d) =>
        !db.attempts.some((a) => a.order_id === params[0] && a.driver_id === d.id));
      return { rows, rowCount: rows.length };
    }
    if (s.includes("INSERT INTO tinulung_dispatch_attempts")) {
      attemptSeq += 1;
      const row = {
        id: `att-${attemptSeq}`, order_id: params[0], driver_id: params[1],
        status: "OFFERED", expires_at: params[2],
      };
      db.attempts.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes("to_regclass")) {
      return { rows: [{ tbl: "tinulung_driver_payouts" }], rowCount: 1 };
    }
    if (s.includes("FROM tinulung_driver_payouts")) {
      return { rows: [{ reserve: 0, active_count: 0 }], rowCount: 1 };
    }
    if (s.includes("FROM tinulung_tariff_configurations")) {
      // Audit kritis 9: komisi dibaca lewat client transaksi yang sama.
      return {
        rows: [{
          service_key: params[0], base_fare: 10000, per_km_rate: 2000,
          per_minute_rate: 0, tier_threshold_km: 10, per_km_rate_after_tier: 2000,
          minimum_fare: 10000, platform_commission_percent: 5,
          surge_multiplier: 1, is_active: true,
        }],
        rowCount: 1,
      };
    }
    if (s.includes("SUM(credit - debit)")) {
      const balance = db.ledger
        .filter((e) => e.account === params[0])
        .reduce((sum, e) => sum + e.credit - e.debit, 0);
      return { rows: [{ balance }], rowCount: 1 };
    }
    throw new Error(`query tak dikenal fake requeue: ${s.slice(0, 120)}`);
  },
};

const r = await requeue.requeueOrderAfterDriverCancel(fakeClient, { ...db.order }, {
  driverId: "driver-batal",
  reason: "ban bocor",
});
cek("11: requeue berhasil, bukan batal", [r.requeued, r.cancelled], [true, false]);
cek("11: order kembali SEARCHING tanpa driver",
  [db.order.status, db.order.driver_id], ["SEARCHING", null]);
cek("11: ditawarkan ke driver lain", r.next_offer?.driver.id, "driver-baru");
cek("11: attempt driver pembatal REJECTED (tidak ditawari lagi)",
  db.attempts.find((a) => a.id === "att-accepted").status, "REJECTED");
cek("11: tidak ada refund (Saldo tetap ditahan)",
  db.ledger.some((e) => e.idempotency_key.startsWith("refund:")), false);
cek("11: log SEARCHING oleh driver + alasan",
  db.stateLogs.map((l) => [l.to_status, l.changed_by_role, l.note.includes("ban bocor")]),
  [["SEARCHING", "DRIVER", true]]);
// IN_TRIP tidak bisa requeue.
let inTripCode = null;
try {
  await requeue.requeueOrderAfterDriverCancel(
    fakeClient, { ...db.order, status: "IN_TRIP", driver_id: "driver-baru" },
    { driverId: "driver-baru", reason: "x" },
  );
} catch (err) { inTripCode = err.code; }
cek("11: IN_TRIP ditolak DRIVER_CANCEL_TOO_LATE", inTripCode, "DRIVER_CANCEL_TOO_LATE");
// Jalur /cancel biasa oleh driver memakai requeue yang sama.
const cancelRoute = src("app/api/tinulung/orders/[id]/cancel/route.js");
cek("11: /cancel driver -> requeueOrderAfterDriverCancel sebelum cancelOrderInTx",
  cancelRoute.indexOf("requeueOrderAfterDriverCancel") <
    cancelRoute.indexOf("cancelOrderInTx(client, order, actor)"),
  true);
// Kompensasi merchant: rencana + penanda, tanpa pembayaran karangan.
const plan = sweep.merchantCompensationPlan({
  id: "uji-food-1", merchant_id: "merch-1", merchant_status: "READY",
  merchant_food_total: 40000,
});
cek("11: kompensasi merchant PENDING_REVIEW + penanda state log",
  [plan.status, plan.food_total, plan.note.includes("[KOMPENSASI_MERCHANT:PENDING_REVIEW")],
  ["PENDING_REVIEW", 40000, true]);
cek("11: non-food / belum diterima = tanpa kompensasi",
  [sweep.merchantCompensationPlan({ id: "x", merchant_id: null, merchant_status: null }),
   sweep.merchantCompensationPlan({ id: "x", merchant_id: "m", merchant_status: "PENDING" })],
  [null, null]);
const sweepSrc = src("app/lib/tinulung-searching-sweep.js");
cek("11: sweep mencatat kompensasi + notifikasi merchant, tanpa kredit ledger kompensasi",
  sweepSrc.includes("merchantCompensationPlan(order)") &&
    sweepSrc.includes("MERCHANT_COMPENSATION") &&
    !sweepSrc.includes("MERCHANT_PAYABLE"),
  true);

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
