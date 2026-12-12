// Uji anti fake-order (migrasi 044) — tanpa DB.
// Jalankan: node scripts/test-fake-order.mjs
delete process.env.DATABASE_URL;

const {
  normalizeDeviceSignals,
  blockDecision,
  checkDeviceBlocklist,
  reportFakeOrder,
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
    orders: [{
      id: "order-1", customer_id: "cust-1", driver_id: "drv-1", status: "IN_TRIP",
      payment_method: "Saldo", total_fare: 20000, goods_estimate: 0,
    }],
    ledger: [{ account: "CUSTOMER_WALLET:cust-1", idempotency_key: "pay:order-1", debit: 20000, credit: 0 }],
    users: [{ id: "cust-1", blocked_at: null, blocked_reason: null }],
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
      if (s.includes("INSERT INTO tinulung_fake_order_reports")) {
        if (db.reports.some((r) => r.order_id === params[0] && r.driver_id === params[1])) return { rows: [] };
        const row = { id: `rep-${++seq}`, order_id: params[0], driver_id: params[1], customer_id: params[2], reason: params[3], note: params[4] };
        db.reports.push(row);
        return { rows: [row] };
      }
      if (s.includes("FROM tinulung_fake_order_reports")) {
        return { rows: db.reports.filter((r) => r.order_id === params[0] && r.driver_id === params[1]) };
      }
      if (s.includes("UPDATE tinulung_users SET blocked_at = COALESCE")) {
        const u = db.users.find((x) => x.id === params[0]);
        if (u && !u.blocked_at) u.blocked_at = new Date().toISOString();
        if (u) u.blocked_reason = params[1];
        return { rows: [] };
      }
      if (s.includes("UPDATE tinulung_users SET blocked_at = NULL")) {
        const u = db.users.find((x) => x.id === params[0]);
        if (u) { u.blocked_at = null; u.blocked_reason = null; }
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

// Laporan pertama: blokir otomatis + trip IN_TRIP diakhiri
const first = await reportFakeOrder({ orderId: "order-1", driverId: "drv-1", reason: "UNREACHABLE" }, client);
cek("laporan pertama", first.alreadyReported, false);
cek("trip diakhiri dari IN_TRIP", [first.orderEnded, first.orderStatus, client.db.orders[0].status],
  [true, "CANCELLED", "CANCELLED"]);
cek("alasan batal FAKE_ORDER", client.db.orders[0].cancel_reason, "FAKE_ORDER");
cek("refund Saldo pelanggan penuh", [first.refunded,
  client.db.ledger.filter((e) => e.idempotency_key === "refund:order-1").map((e) => [e.account, e.credit])],
  [true, [["CUSTOMER_WALLET:cust-1", 20000]]]);
cek("tanpa potongan saldo driver",
  client.db.ledger.filter((e) => String(e.account).includes("drv-1")), []);
cek("akun terblokir", Boolean(client.db.users[0].blocked_at), true);
cek("sesi dicabut", Boolean(client.db.sessions[0].revoked_at), true);
cek("blocklist terisi device+fp+ip",
  client.db.blocklist.map((b) => [b.device_id, b.fingerprint, b.ip_address]),
  [[DEVICE, FP, IP]]);

// Laporan kedua idempoten
const second = await reportFakeOrder({ orderId: "order-1", driverId: "drv-1", reason: "OTHER" }, client);
cek("laporan kedua idempoten", [second.alreadyReported, client.db.reports.length, client.db.blocklist.length],
  [true, 1, 1]);
cek("laporan kedua order tetap berakhir, refund tidak dobel",
  [second.orderEnded, client.db.ledger.filter((e) => e.idempotency_key === "refund:order-1").length],
  [true, 1]);

// Daftar ulang: device sama ditolak, fingerprint sama ditolak,
// IP sama saja TIDAK ditolak, perangkat baru lolos.
cek("daftar ulang device sama", await checkDeviceBlocklist({ deviceId: DEVICE }, client),
  { blocked: true, flagged: true });
cek("daftar ulang fingerprint sama", await checkDeviceBlocklist({ fingerprint: FP }, client),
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

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
