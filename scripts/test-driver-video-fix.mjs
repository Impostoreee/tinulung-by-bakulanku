// Uji snapshot Beranda driver (bug video 12 Des 2026): kembali dari
// Dokumen tidak boleh menampilkan OFFLINE/avatar inisial/chip "—"
// selama snapshot masih segar; snapshot basi tidak boleh mengklaim
// ONLINE melewati jendela auto-offline server (150 detik).
import assert from "node:assert";
import {
  buildDriverSnapshot,
  usableDriverSnapshot,
} from "../app/lib/tinulung-driver-snapshot.js";

const now = 1_800_000_000_000;
const snap = buildDriverSnapshot({
  driverId: "driver-1",
  online: true,
  gps: { lat: -7.62, lng: 111.52, bearing: 90, updated_at: "2026-12-12T05:56:00Z" },
  earnedToday: 0,
  facePhotoUrl: "/api/tinulung/drivers/driver-1/documents/doc-1/file",
  name: "Fajar Wedar Ramdhani",
}, now);

// Segar (30 detik): online + gps + chip + avatar pulih.
let u = usableDriverSnapshot(snap, "driver-1", now + 30_000);
assert.equal(u.online, true);
assert.equal(u.gps.lat, -7.62);
assert.equal(u.earned_today, 0);
assert.ok(u.face_photo_url.includes("/file"));
assert.equal(u.name, "Fajar Wedar Ramdhani");

// Lewat 150 detik: online/gps tidak diklaim lagi, chip/avatar tetap.
u = usableDriverSnapshot(snap, "driver-1", now + 151_000);
assert.equal(u.online, false);
assert.equal(u.gps, null);
assert.equal(u.earned_today, 0);
assert.ok(u.face_photo_url);

// Driver lain: snapshot tidak dipakai.
assert.equal(usableDriverSnapshot(snap, "driver-2", now), null);
// Rusak/kosong: null, bukan error.
assert.equal(usableDriverSnapshot(null, "driver-1", now), null);
assert.equal(usableDriverSnapshot({ driver_id: "driver-1" }, "driver-1", now), null);
// Lewat sehari: kedaluwarsa total.
assert.equal(usableDriverSnapshot(snap, "driver-1", now + 25 * 60 * 60 * 1000), null);

// Offline tersimpan tetap offline; gps tidak valid dibuang.
const off = buildDriverSnapshot({ driverId: "driver-1", online: false, gps: { lat: "x", lng: 1 } }, now);
u = usableDriverSnapshot(off, "driver-1", now + 1000);
assert.equal(u.online, false);
assert.equal(u.gps, null);
assert.equal(u.earned_today, null);

console.log("test-driver-video-fix: SEMUA LULUS");
