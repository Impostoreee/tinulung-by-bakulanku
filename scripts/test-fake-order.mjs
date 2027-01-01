// Uji anti fake-order HYBRID (migrasi 054) — tanpa DB.
// Jalankan: node scripts/test-fake-order.mjs
delete process.env.DATABASE_URL;

const {
  normalizeDeviceSignals,
  blockDecision,
  checkDeviceBlocklist,
  reportFakeOrder,
  reviewFakeOrderReport,
  assertOrderNotRestricted,
  decideFakeOrderAction,
  isOrderRestricted,
  restrictionUntilFrom,
  unblockAccount,
} = await import("../app/lib/tinulung-fake-order.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

const DEVICE = "11111111-1111-4111-8111-111111111111";
const DEVICE2 = "22222222-2222-4222-8222-222222222222";
const FP = "abcdef0123456789";
const IP = "36.68.1.2";

// Fake client: tabel in-memory untuk orders/users/sessions/signals/
// reports/blocklist, mengenali SQL lib dari kata kuncinya.
function fakeClient() {
  const db = {
    orders: [
      { id: "order-1", customer_id: "cust-1", driver_id: "drv-1", status: "IN_TRIP",
        payment_method: "Saldo", total_fare: 20000, goods_estimate: 0 },
      { id: "order-2", customer_id: "cust-1", driver_id: "drv-2", status: "ASSIGNED",
        payment_method: "Tunai", total_fare: 15000, goods_estimate: 0 },
      { id: "order-3", customer_id: "cust-1", driver_id: "drv-1", status: "ASSIGNED",
        payment_method: "Tunai", total_fare: 15000, goods_estimate: 0 },
    ],
    ledger: [{ account: "CUSTOMER_WALLET:cust-1", idempotency_key: "pay:order-1", debit: 20000, credit: 0 }],
    users: [{ id: "cust-1", blocked_at: null, blocked_reason: null, order_restricted_until: null, order_restriction_reason: null }],
    sessions: [{ user_id: "cust-1", revoked_at: null }],
    signals: [{ user_id: "cust-1", order_id: "order-1", device_id: DEVICE, fingerprint: FP, ip_address: IP }],
    reports: [],
    blocklist: [],
  };
  let seq = 0;
  return {
    db,
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, " ");
      if (s.includes("FROM tinulung_orders")) {
        return { rows: db.orders.filter((o) => o.id === params[0]) };
      }
      if (s.startsWith("SAVEPOINT") || s.startsWith("RELEASE SAVEPOINT") || s.startsWith("ROLLBACK TO SAVEPOINT")) {
        return { rows: [] };
      }
      if (s.includes("UPDATE tinulung_orders") && s.includes("status = 'CANCELLED'")) {
        const o = db.orders.find((x) => x.id === params[0] && x.status === params[1]);
        if (!o) return { rows: [] };
        o.status = "CANCELLED";
        o.cancel_reason = params[2] ?? o.cancel_reason ?? null;
        return { rows: [o] };
      }
      if (s.includes("FROM tinulung_ledger_entries")) {
        return { rows: db.ledger.filter((e) => e.idempotency_key === params[0]) };
      }
      if (s.includes("INSERT INTO tinulung_ledger_entries")) {
        if (db.ledger.some((e) => e.idempotency_key === params[6])) return { rows: [] };
        const row = { account: params[0], entry_type: params[1], ref_type: params[2], ref_id: params[3], debit: params[4], credit: params[5], idempotency_key: params[6] };
        db.ledger.push(row);
        return { rows: [row] };
      }
      if (s.includes("to_regclass")) return { rows: [{ tbl: null }] };
      if (s.includes("INSERT INTO tinulung_order_state_logs")) return { rows: [] };
      if (s.includes("UPDATE tinulung_dispatch_attempts")) return { rows: [] };
      if (s.includes("UPDATE tinulung_drivers SET last_idle_at")) return { rows: [] };
      if (s.includes("LIMIT 0")) return { rows: [] };
      if (s.includes("SELECT id FROM tinulung_users")) {
        return { rows: db.users.filter((u) => u.id === params[0]) };
      }
      if (s.includes("SELECT order_restricted_until FROM tinulung_users")) {
        return { rows: db.users.filter((u) => u.id === params[0]) };
      }
      if (s.includes("SELECT driver_id, review_status FROM tinulung_fake_order_reports")) {
        return { rows: db.reports.filter((r) => r.customer_id === params[0]
          && !(r.order_id === params[1] && r.driver_id === params[2])) };
      }
      if (s.includes("UPDATE tinulung_users") && s.includes("order_restricted_until = $2")) {
        const u = db.users.find((x) => x.id === params[0]);
        if (u) { u.order_restricted_until = params[1]; u.order_restriction_reason = params[2]; }
        return { rows: [] };
      }
      if (s.includes("UPDATE tinulung_users") && s.includes("order_restricted_until = NULL") && s.includes("blocked_at IS NULL")) {
        const u = db.users.find((x) => x.id === params[0] && !x.blocked_at);
        if (u) { u.order_restricted_until = null; u.order_restriction_reason = null; }
        return { rows: [] };
      }
      if (s.includes("SELECT * FROM tinulung_fake_order_reports WHERE id")) {
        return { rows: db.reports.filter((r) => r.id === params[0]) };
      }
      if (s.includes("UPDATE tinulung_fake_order_reports")) {
        const r = db.reports.find((x) => x.id === params[0]);
        if (r) { r.review_status = params[1]; r.reviewed_by = params[2]; r.review_reason = params[3]; }
        return { rows: r ? [r] : [] };
      }
      if (s.includes("review_status = 'PENDING'")) {
        return { rows: db.reports.filter((r) => r.customer_id === params[0] && r.review_status === "PENDING") };
      }
      if (s.includes("INSERT INTO tinulung_fake_order_reports")) {
        if (db.reports.some((r) => r.order_id === params[0] && r.driver_id === params[1])) return { rows: [] };
        const row = { id: `rep-${++seq}`, order_id: params[0], driver_id: params[1], customer_id: params[2], reason: params[3], note: params[4],
          review_status: params[5] ?? "PENDING", restriction_until: params[6] ?? null };
        db.reports.push(row);
        return { rows: [row] };
      }
      if (s.includes("FROM tinulung_fake_order_reports")) {
        return { rows: db.reports.filter((r) => r.order_id === params[0] && r.driver_id === params[1]) };
      }
      if (s.includes("UPDATE tinulung_users SET blocked_at = COALESCE")) {
        const u = db.users.find((x) => x.id === params[0]);
        if (u && !u.blocked_at) u.blocked_at = new Date().toISOString();
        if (u) { u.blocked_reason = params[1]; u.order_restricted_until = null; }
        return { rows: [] };
      }
      if (s.includes("UPDATE tinulung_users SET blocked_at = NULL")) {
        const u = db.users.find((x) => x.id === params[0]);
        if (u) { u.blocked_at = null; u.blocked_reason = null; u.order_restricted_until = null; }
        return { rows: [] };
      }
      if (s.includes("UPDATE tinulung_sessions")) {
        for (const sess of db.sessions) if (sess.user_id === params[0]) sess.revoked_at = new Date().toISOString();
        return { rows: [] };
      }
      if (s.includes("FROM tinulung_device_signals")) {
        return { rows: db.signals.filter((x) => x.order_id === params[0] || x.user_id === params[1]) };
      }
      if (s.includes("INSERT INTO tinulung_blocklist")) {
        const row = { id: `blk-${++seq}`, user_id: params[0], report_id: params[1], device_id: params[2], fingerprint: params[3], ip_address: params[4], active: true };
        db.blocklist.push(row);
        return { rows: [row] };
      }
      if (s.includes("bool_or(device_id")) {
        const active = db.blocklist.filter((b) => b.active);
        return { rows: [{
          device_match: active.some((b) => b.device_id && b.device_id === params[0]),
          fingerprint_match: active.some((b) => b.fingerprint && b.fingerprint === params[1]),
          ip_match: active.some((b) => b.ip_address && b.ip_address === params[2]),
        }] };
      }
      if (s.includes("FROM tinulung_blocklist WHERE id")) {
        return { rows: db.blocklist.filter((b) => b.id === params[0]) };
      }
      if (s.includes("UPDATE tinulung_blocklist")) {
        for (const b of db.blocklist) {
          if (b.active && (b.id === params[0] || (b.user_id && b.user_id === params[3]))) {
            b.active = false; b.unblock_reason = params[2];
          }
        }
        return { rows: [] };
      }
      throw new Error(`SQL tak dikenal di fake client: ${s.slice(0, 90)}`);
    },
  };
}

// Normalisasi + keputusan murni
cek("device valid", normalizeDeviceSignals({ device_id: DEVICE, device_fingerprint: FP }),
  { deviceId: DEVICE, fingerprint: FP });
cek("device sampah dibuang", normalizeDeviceSignals({ device_id: "x", device_fingerprint: "y" }),
  { deviceId: null, fingerprint: null });
cek("IP saja tidak memblokir", blockDecision({ ipMatch: true }), { blocked: false, flagged: true });
cek("device memblokir", blockDecision({ deviceMatch: true }), { blocked: true, flagged: true });
cek("fingerprint memblokir", blockDecision({ fingerprintMatch: true }), { blocked: true, flagged: true });

const client = fakeClient();

// Driver lain tidak bisa melaporkan
let err = null;
try { await reportFakeOrder({ orderId: "order-1", driverId: "drv-lain", reason: "UNREACHABLE" }, client); }
catch (e) { err = e.code; }
cek("driver lain ditolak", err, "ORDER_NOT_FOUND");

// Logika keputusan murni hybrid
cek("pertama = REVIEW", decideFakeOrderAction([], "drv-1"), "REVIEW");
cek("kedua driver berbeda = BLOCK",
  decideFakeOrderAction([{ driver_id: "drv-1", review_status: "PENDING" }], "drv-2"), "BLOCK");
cek("driver sama = ESCALATE, bukan blokir",
  decideFakeOrderAction([{ driver_id: "drv-1", review_status: "PENDING" }], "drv-1"), "ESCALATE");
cek("dismiss tidak dihitung",
  decideFakeOrderAction([{ driver_id: "drv-1", review_status: "DISMISSED" }], "drv-2"), "REVIEW");
const now = new Date("2027-01-01T00:00:00Z");
cek("batasan 7 hari", restrictionUntilFrom(now).toISOString(), "2027-01-08T00:00:00.000Z");
cek("batasan aktif sebelum kedaluwarsa",
  isOrderRestricted("2027-01-08T00:00:00Z", new Date("2027-01-07T00:00:00Z")), true);
cek("batasan terangkat sesudah 7 hari",
  isOrderRestricted("2027-01-08T00:00:00Z", new Date("2027-01-08T00:00:01Z")), false);

// Laporan pertama: REVIEW + batasan sementara, BUKAN blokir permanen
const first = await reportFakeOrder({ orderId: "order-1", driverId: "drv-1", reason: "UNREACHABLE" }, client);
cek("laporan pertama aksi REVIEW", [first.alreadyReported, first.action], [false, "REVIEW"]);
cek("trip diakhiri dari IN_TRIP", [first.orderEnded, first.orderStatus, client.db.orders[0].status],
  [true, "CANCELLED", "CANCELLED"]);
cek("alasan batal FAKE_ORDER", client.db.orders[0].cancel_reason, "FAKE_ORDER");
cek("refund Saldo pelanggan penuh", [first.refunded,
  client.db.ledger.filter((e) => e.idempotency_key === "refund:order-1").map((e) => [e.account, e.credit])],
  [true, [["CUSTOMER_WALLET:cust-1", 20000]]]);
cek("tanpa potongan saldo driver",
  client.db.ledger.filter((e) => String(e.account).includes("drv-1")), []);
cek("akun TIDAK terblokir permanen", client.db.users[0].blocked_at, null);
cek("sesi TIDAK dicabut", client.db.sessions[0].revoked_at, null);
cek("blocklist masih kosong", client.db.blocklist.length, 0);
cek("batasan sementara terpasang", Boolean(client.db.users[0].order_restricted_until), true);
cek("laporan PENDING di antrean review", client.db.reports[0].review_status, "PENDING");
err = null;
try { await assertOrderNotRestricted("cust-1", client); } catch (e) { err = e.code; }
cek("order baru ditolak selama dibatasi", err, "ORDER_RESTRICTED");

// Laporan ulang idempoten
const second = await reportFakeOrder({ orderId: "order-1", driverId: "drv-1", reason: "OTHER" }, client);
cek("laporan ulang idempoten", [second.alreadyReported, client.db.reports.length, client.db.blocklist.length],
  [true, 1, 0]);
cek("refund tidak dobel",
  client.db.ledger.filter((e) => e.idempotency_key === "refund:order-1").length, 1);

// Laporan kedua dari driver BERBEDA: blokir permanen otomatis
const third = await reportFakeOrder({ orderId: "order-2", driverId: "drv-2", reason: "ADDRESS_NOT_FOUND" }, client);
cek("kedua driver berbeda aksi BLOCK", third.action, "BLOCK");
cek("akun terblokir permanen", Boolean(client.db.users[0].blocked_at), true);
cek("sesi dicabut", Boolean(client.db.sessions[0].revoked_at), true);
cek("batasan sementara digantikan blokir", client.db.users[0].order_restricted_until, null);
cek("blocklist terisi device+fp+ip",
  client.db.blocklist.map((b) => [b.device_id, b.fingerprint, b.ip_address]),
  [[DEVICE, FP, IP]]);

// Daftar ulang: device sama ditolak, IP sama saja TIDAK ditolak
cek("daftar ulang device sama", await checkDeviceBlocklist({ deviceId: DEVICE }, client),
  { blocked: true, flagged: true });
cek("IP sama saja lolos (ditandai)", await checkDeviceBlocklist({ deviceId: DEVICE2, ip: IP }, client),
  { blocked: false, flagged: true });
cek("perangkat baru lolos", await checkDeviceBlocklist({ deviceId: DEVICE2, fingerprint: "0123456789abcdef", ip: "1.2.3.4" }, client),
  { blocked: false, flagged: false });

// Unblock wajib alasan, lalu akun + perangkat pulih
err = null;
try { await unblockAccount({ blocklistId: client.db.blocklist[0].id, adminLabel: "admin", reason: "" }, client); }
catch (e) { err = e.code; }
cek("unblock tanpa alasan ditolak", err, "INVALID_REASON");
const un = await unblockAccount({ blocklistId: client.db.blocklist[0].id, adminLabel: "admin", reason: "Laporan keliru" }, client);
cek("unblock berhasil", un.alreadyUnblocked, false);
cek("akun pulih", client.db.users[0].blocked_at, null);
cek("device sama lolos sesudah unblock", await checkDeviceBlocklist({ deviceId: DEVICE, fingerprint: FP, ip: IP }, client),
  { blocked: false, flagged: false });

// Skenario driver sama berulang: ESCALATE, tidak auto-blokir;
// lalu admin DISMISS: batasan terangkat dan tidak dihitung lagi.
const c2 = fakeClient();
await reportFakeOrder({ orderId: "order-1", driverId: "drv-1", reason: "UNREACHABLE" }, c2);
const esc = await reportFakeOrder({ orderId: "order-3", driverId: "drv-1", reason: "UNREACHABLE" }, c2);
cek("driver sama berulang = ESCALATE", esc.action, "ESCALATE");
cek("eskalasi tidak memblokir", [c2.db.users[0].blocked_at, c2.db.blocklist.length], [null, 0]);
err = null;
try { await reviewFakeOrderReport({ reportId: c2.db.reports[0].id, adminLabel: "admin", reason: "", decision: "DISMISS" }, c2); }
catch (e) { err = e.code; }
cek("review tanpa alasan ditolak", err, "INVALID_REASON");
await reviewFakeOrderReport({ reportId: c2.db.reports[0].id, adminLabel: "admin", reason: "HP pelanggan mati, terbukti sungguhan", decision: "DISMISS" }, c2);
cek("dismiss pertama: batasan tetap (laporan kedua masih pending)",
  Boolean(c2.db.users[0].order_restricted_until), true);
await reviewFakeOrderReport({ reportId: c2.db.reports[1].id, adminLabel: "admin", reason: "Sudah diklarifikasi", decision: "DISMISS" }, c2);
cek("semua dismiss: batasan terangkat", c2.db.users[0].order_restricted_until, null);
const afterDismiss = await reportFakeOrder({ orderId: "order-2", driverId: "drv-2", reason: "OTHER" }, c2);
cek("sesudah dismiss, laporan driver lain = REVIEW lagi", afterDismiss.action, "REVIEW");

// Skenario admin CONFIRM laporan pertama: blokir permanen
const c3 = fakeClient();
await reportFakeOrder({ orderId: "order-1", driverId: "drv-1", reason: "REFUSED_PAY" }, c3);
const conf = await reviewFakeOrderReport(
  { reportId: c3.db.reports[0].id, adminLabel: "admin", reason: "Terbukti fake dari chat", decision: "CONFIRM" }, c3);
cek("confirm admin", [conf.alreadyReviewed, c3.db.reports[0].review_status], [false, "CONFIRMED"]);
cek("confirm memblokir permanen", Boolean(c3.db.users[0].blocked_at), true);
cek("confirm mengisi blocklist", c3.db.blocklist.length, 1);
const conf2 = await reviewFakeOrderReport(
  { reportId: c3.db.reports[0].id, adminLabel: "admin", reason: "Ulang", decision: "DISMISS" }, c3);
cek("review ulang idempoten", conf2.alreadyReviewed, true);

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
