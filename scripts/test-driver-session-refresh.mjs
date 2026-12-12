// Uji pemulihan sesi dashboard driver saat refresh (12 Des 2026):
// cache kosong + cookie ada -> pulih dari server; tanpa sesi ->
// "none" (halaman mengarahkan /masuk, bukan form ID manual);
// server tak terjangkau -> cache dipakai / "unknown", bukan tamu.
import assert from "node:assert";
import {
  driverSessionFromServerUser,
  resolveDriverSession,
} from "../app/lib/tinulung-driver-session.js";

const serverUser = {
  id: "user-1", role: "DRIVER", name: "Fajar Wedar Ramdhani",
  phone: "+628551866686", driver_id: "driver-uuid-1", driver_code: "TL-0001",
};

// Cache kosong, cookie sesi ada: pulih + cache ditulis.
let r = resolveDriverSession({ cache: null, serverUser, serverStatus: 200 });
assert.equal(r.state, "ready");
assert.equal(r.driver.id, "driver-uuid-1");
assert.equal(r.driver.driver_code, "TL-0001");
assert.equal(r.writeCache.id, "driver-uuid-1");
assert.equal(r.clearCache, false);

// Cache sama dengan server: siap, tidak menulis ulang.
r = resolveDriverSession({
  cache: { id: "driver-uuid-1", name: "Fajar Wedar Ramdhani", driver_code: "TL-0001" },
  serverUser, serverStatus: 200,
});
assert.equal(r.state, "ready");
assert.equal(r.writeCache, null);

// Cache driver lain: sesi server menang, cache diganti.
r = resolveDriverSession({
  cache: { id: "driver-lain", name: "Orang Lain" },
  serverUser, serverStatus: 200,
});
assert.equal(r.state, "ready");
assert.equal(r.driver.id, "driver-uuid-1");
assert.equal(r.writeCache.id, "driver-uuid-1");

// Benar-benar tidak ada sesi (401): none + cache basi dibersihkan.
r = resolveDriverSession({
  cache: { id: "driver-uuid-1", name: "Fajar" },
  serverUser: null, serverStatus: 401,
});
assert.equal(r.state, "none");
assert.equal(r.driver, null);
assert.equal(r.clearCache, true);

// Sesi pelanggan (tanpa driver_id) bukan sesi driver.
r = resolveDriverSession({
  cache: null,
  serverUser: { id: "user-2", role: "CUSTOMER", driver_id: null },
  serverStatus: 200,
});
assert.equal(r.state, "none");

// Server tak terjangkau + cache ada: tetap masuk dari cache.
r = resolveDriverSession({
  cache: { id: "driver-uuid-1", name: "Fajar", driver_code: "TL-0001" },
  serverUser: null, serverStatus: 0,
});
assert.equal(r.state, "ready");
assert.equal(r.driver.id, "driver-uuid-1");
assert.equal(r.clearCache, false);

// Server tak terjangkau + cache kosong: unknown (coba lagi),
// BUKAN none dan bukan form ID manual.
r = resolveDriverSession({ cache: null, serverUser: null, serverStatus: 503 });
assert.equal(r.state, "unknown");
assert.equal(r.driver, null);

// driver_code lama dari cache dipertahankan bila server belum
// mengirimnya; nama cache jadi cadangan.
const restored = driverSessionFromServerUser(
  { driver_id: "driver-uuid-1", name: null },
  { id: "driver-uuid-1", name: "Fajar", driver_code: "TL-0001" },
);
assert.equal(restored.name, "Fajar");
assert.equal(restored.driver_code, "TL-0001");
assert.equal(driverSessionFromServerUser({ driver_id: null }), null);
assert.equal(driverSessionFromServerUser(null), null);

console.log("test-driver-session-refresh: SEMUA LULUS");
