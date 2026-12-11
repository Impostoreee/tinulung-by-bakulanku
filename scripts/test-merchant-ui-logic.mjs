// Uji logika murni UI merchant (bug prioritas audit 12 Des 2026):
// jendela respons order terjadwal, badge actionable, token urutan
// muat, guard sinkron klik ganda. Jalankan: node scripts/test-merchant-ui-logic.mjs
import assert from "node:assert/strict";
import {
  orderRespondState,
  actionablePendingCount,
  createLoadSeq,
  createSyncGuard,
  RESPOND_WINDOW_MS,
} from "../app/lib/tinulung-merchant-ui-logic.js";

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`OK   ${name}`);
}

const now = Date.parse("2026-12-12T10:00:00+07:00");
const iso = (ms) => new Date(ms).toISOString();

ok("order biasa tanpa jadwal bisa direspons", () => {
  assert.equal(orderRespondState({}, now).canRespond, true);
});

ok("order terjadwal besok belum bisa direspons", () => {
  const o = {
    can_respond: false,
    scheduled_at: iso(now + 24 * 3600e3),
    respond_opens_at: iso(now + 24 * 3600e3 - RESPOND_WINDOW_MS),
  };
  const s = orderRespondState(o, now);
  assert.equal(s.canRespond, false);
  assert.equal(s.scheduled, true);
  assert.equal(s.opensAtMs, now + 24 * 3600e3 - RESPOND_WINDOW_MS);
});

ok("jendela terbuka sesudah potret server: tombol aktif tanpa polling", () => {
  const o = {
    can_respond: false,
    scheduled_at: iso(now + 10 * 60e3),
    respond_opens_at: iso(now - 20 * 60e3),
  };
  assert.equal(orderRespondState(o, now).canRespond, true);
});

ok("order lama tanpa can_respond diturunkan dari scheduled_at", () => {
  const far = { scheduled_at: iso(now + 2 * 3600e3) };
  assert.equal(orderRespondState(far, now).canRespond, false);
  const near = { scheduled_at: iso(now + 10 * 60e3) };
  assert.equal(orderRespondState(near, now).canRespond, true);
});

ok("badge hanya menghitung yang bisa direspons", () => {
  const pending = [
    {},
    { can_respond: false, scheduled_at: iso(now + 24 * 3600e3), respond_opens_at: iso(now + 23.5 * 3600e3) },
    { can_respond: true, scheduled_at: iso(now + 10 * 60e3), respond_opens_at: iso(now - 20 * 60e3) },
  ];
  assert.equal(actionablePendingCount(pending, now), 2);
  assert.equal(actionablePendingCount(null, now), 0);
});

ok("token urutan: load lama yang selesai belakangan dibuang", () => {
  const seq = createLoadSeq();
  const first = seq.next();
  const second = seq.next();
  assert.equal(seq.isCurrent(first), false);
  assert.equal(seq.isCurrent(second), true);
  seq.invalidate();
  assert.equal(seq.isCurrent(second), false);
});

ok("guard sinkron: ketukan kedua pada tick sama ditolak", () => {
  const g = createSyncGuard();
  assert.equal(g.tryLock(), true);
  assert.equal(g.tryLock(), false);
  g.unlock();
  assert.equal(g.tryLock(), true);
});

console.log(`\nSEMUA LULUS (${passed} cek)`);
