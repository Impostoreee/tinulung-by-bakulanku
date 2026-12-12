// Uji kelayakan accept + kesegaran GPS (klaster C poin 4 & 7) — tanpa DB.
// Jalankan: node scripts/test-accept-eligibility.mjs
delete process.env.DATABASE_URL;

const {
  vehicleMatchesService,
  evaluateAcceptEligibility,
} = await import("../app/lib/tinulung-accept-eligibility.js");
const {
  GPS_FRESH_SECONDS,
  AUTO_OFFLINE_SECONDS,
  HEARTBEAT_INTERVAL_MS,
  gpsFreshness,
  presenceState,
} = await import("../app/lib/tinulung-driver-presence.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---- kesegaran GPS selaras heartbeat ----
cek("jendela dispatch 45 detik", GPS_FRESH_SECONDS, 45);
cek("auto-offline 150 detik", AUTO_OFFLINE_SECONDS, 150);
cek("heartbeat 10 detik", HEARTBEAT_INTERVAL_MS, 10000);
const now = Date.now();
cek("umur 30 detik masih FRESH (heartbeat 10 dtk + toleransi)",
  gpsFreshness(new Date(now - 30000).toISOString(), now).freshness, "FRESH");
cek("umur 60 detik STALE",
  gpsFreshness(new Date(now - 60000).toISOString(), now).freshness, "STALE");
cek("tanpa lokasi EXPIRED", gpsFreshness(null, now).freshness, "EXPIRED");
cek("UI online tapi server offline -> auto_offline",
  presenceState({ expectedOnline: true, serverOnline: false, lastLocationAt: new Date(now).toISOString(), nowMs: now }),
  "auto_offline");
cek("online tapi lokasi 90 detik -> stale",
  presenceState({ expectedOnline: true, serverOnline: true, lastLocationAt: new Date(now - 90000).toISOString(), nowMs: now }),
  "stale");
cek("online lokasi segar -> ok",
  presenceState({ expectedOnline: true, serverOnline: true, lastLocationAt: new Date(now - 5000).toISOString(), nowMs: now }),
  "ok");
cek("memang offline -> ok",
  presenceState({ expectedOnline: false, serverOnline: false, lastLocationAt: null, nowMs: now }),
  "ok");

// ---- kendaraan/kategori ----
const motor = { vehicle_type: "MOTOR", vehicle_category: "standard" };
const motorComfort = { vehicle_type: "MOTOR", vehicle_category: "comfort" };
const mobil = { vehicle_type: "MOBIL", vehicle_category: "standard" };
const mobilXl = { vehicle_type: "MOBIL", vehicle_category: "xl" };
const pickup = { vehicle_type: "PICKUP", vehicle_category: "standard" };
cek("T-Bike ke motor", vehicleMatchesService("motor", motor), true);
cek("T-Bike ke mobil ditolak", vehicleMatchesService("motor", mobil), false);
cek("Comfort hanya motor comfort", vehicleMatchesService("bike_comfort", motor), false);
cek("Comfort ke motor comfort", vehicleMatchesService("bike_comfort", motorComfort), true);
cek("Mobil Hemat ke mobil XL boleh", vehicleMatchesService("hemat", mobilXl), true);
cek("Mobil XL hanya kategori xl", vehicleMatchesService("xl", mobil), false);
cek("Mobil XL ke mobil xl", vehicleMatchesService("xl", mobilXl), true);
cek("Delivery Hemat ke motor (typo dhemt diperbaiki)",
  vehicleMatchesService("dhemat", motor), true);
cek("Delivery Hemat ke mobil ditolak (typo dhemt diperbaiki)",
  vehicleMatchesService("dhemat", mobil), false);
cek("Pickup hanya pickup", vehicleMatchesService("dpickup", pickup), true);
cek("Pickup ke motor ditolak", vehicleMatchesService("dpickup", motor), false);
cek("T-Food tanpa filter kendaraan", vehicleMatchesService("tfood", motor), true);

// ---- evaluasi accept ----
const order = { status: "SEARCHING" };
const driverOk = { status: "APPROVED", is_online: true, ...motor };
const base = { order, driver: driverOk, serviceKey: "motor", docsOk: true, hasActiveTrip: false };
cek("semua layak -> ok", evaluateAcceptEligibility(base), { ok: true });
cek("order sudah diambil", evaluateAcceptEligibility({ ...base, order: { status: "ASSIGNED" } }).code,
  "ORDER_TAKEN");
cek("driver belum approved",
  evaluateAcceptEligibility({ ...base, driver: { ...driverOk, status: "PENDING" } }).code,
  "DRIVER_NOT_APPROVED");
cek("accept saat OFFLINE ditolak jelas",
  evaluateAcceptEligibility({ ...base, driver: { ...driverOk, is_online: false } }),
  { ok: false, code: "DRIVER_OFFLINE", status: 409, messageKey: "srv.dispatch.driver_offline" });
cek("kendaraan tidak cocok",
  evaluateAcceptEligibility({ ...base, driver: { ...driverOk, ...mobil } }).code,
  "VEHICLE_MISMATCH");
cek("dokumen tidak lengkap",
  evaluateAcceptEligibility({ ...base, docsOk: false }).code,
  "DRIVER_DOCS_INCOMPLETE");
cek("sudah punya trip aktif",
  evaluateAcceptEligibility({ ...base, hasActiveTrip: true }).code,
  "DRIVER_BUSY");
cek("offline didahulukan dari busy (sebab paling mendasar)",
  evaluateAcceptEligibility({ ...base, driver: { ...driverOk, is_online: false }, hasActiveTrip: true }).code,
  "DRIVER_OFFLINE");

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
