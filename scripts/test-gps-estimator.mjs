import assert from "node:assert";
import { createGpsEstimator, snapToRoadPoint, distanceMeters, createPointDisplayStabilizer, createAccuracyDisplayStabilizer, createSnapStabilizer } from "../app/lib/tomtom.js";

// Titik benar di Jalan Anggrek, Ponorogo (kira-kira).
const TRUE = { lat: -7.8679, lon: 111.4699 };
const offset = (eastM, northM) => ({
  lat: TRUE.lat + northM / 110540,
  lon: TRUE.lon + eastM / (111320 * Math.cos((TRUE.lat * Math.PI) / 180)),
});
const dist = (p) => distanceMeters(TRUE, p);

// 1) Sampel menyebar ±6 m di sekitar titik benar: estimasi
// gabungan lebih dekat daripada fix tunggal terburuk dan
// akurasi estimasi menajam di bawah akurasi sensor 6 m.
{
  const est = createGpsEstimator();
  const offsets = [
    [5, 3], [-4, 4], [3, -5], [-5, -3], [6, -1], [-2, 6],
    [1, -6], [-6, 1], [4, 4], [-3, -5], [2, 2], [-1, -2],
  ];
  let worst = 0;
  let result = null;
  offsets.forEach(([e, n], i) => {
    const p = offset(e, n);
    worst = Math.max(worst, dist(p));
    result = est.add({ ...p, accuracy: 6, ts: 1000 + i * 1000 });
  });
  assert.ok(dist(result) < worst, `estimasi ${dist(result)} harus < fix terburuk ${worst}`);
  assert.ok(dist(result) < 3, `estimasi dekat titik benar, dapat ${dist(result)} m`);
  assert.equal(result.sensorAccuracy, 6);
  assert.ok(result.accuracy < 6, `akurasi estimasi menajam, dapat ${result.accuracy}`);
  assert.ok(result.accuracy <= 4, `12 sampel 6 m cukup untuk estimasi <=4 m, dapat ${result.accuracy}`);
  assert.equal(result.estimated, true);
}

// 2) Outlier lonjakan 120 m ditolak, estimasi tidak terseret.
{
  const est = createGpsEstimator();
  let result = null;
  for (let i = 0; i < 6; i += 1) {
    result = est.add({ ...offset(2, 1), accuracy: 6, ts: 1000 + i * 1000 });
  }
  const before = { lat: result.lat, lon: result.lon };
  result = est.add({ ...offset(120, 40), accuracy: 8, ts: 8000 });
  assert.ok(distanceMeters(before, result) < 2, "outlier tunggal tidak menggeser estimasi");
  assert.equal(result.samples, 6, "outlier tidak masuk jendela sampel");
}

// 3) Perpindahan nyata: dua sampel berurutan konsisten 80 m
// dari titik lama mereset jendela ke tempat baru.
{
  const est = createGpsEstimator();
  for (let i = 0; i < 5; i += 1) {
    est.add({ ...offset(0, 0), accuracy: 5, ts: 1000 + i * 1000 });
  }
  est.add({ ...offset(80, 0), accuracy: 5, ts: 7000 });
  const result = est.add({ ...offset(81, 1), accuracy: 5, ts: 8000 });
  assert.ok(Math.abs(dist(result) - 81) < 3, `jendela reset ke tempat baru, jarak ${dist(result)}`);
  assert.equal(result.samples, 1);
}

// 4) Snap aman: titik jalan <=20 m dipakai, >20 m ditolak,
// tanpa label jalan tidak snap.
{
  const estimate = { ...TRUE };
  const near = { geocoded: true, street: "Jalan Anggrek", ...offset(8, 3) };
  const far = { geocoded: true, street: "Jalan Anggrek", ...offset(45, 0) };
  const noStreet = { geocoded: true, street: null, ...offset(5, 0) };
  assert.ok(snapToRoadPoint(estimate, near), "snap <=20 m diterima");
  assert.equal(snapToRoadPoint(estimate, far), null, "snap >20 m ditolak");
  assert.equal(snapToRoadPoint(estimate, noStreet), null, "tanpa jalan tidak snap");
}

// 5) Deadband titik tampil: jitter <4 m ditahan (pin diam),
// pergeseran berarti diterima paling cepat tiap 2,5 dtk,
// lompatan besar >=25 m langsung, drift bertahap akhirnya
// meluncur sekali ke estimasi terbaru.
{
  const stab = createPointDisplayStabilizer();
  const first = stab.push(offset(0, 0), 1000);
  assert.equal(first.moved, true);
  for (const [e, n, t] of [[2, 1, 2000], [-3, 2, 3000], [1, -3, 4000], [-2, -2, 5000]]) {
    const r = stab.push(offset(e, n), t);
    assert.equal(r.moved, false, "jitter <4 m tidak menggerakkan pin");
    assert.ok(dist(r) < 0.01, "titik tampil tetap di tempat semula");
  }
  const held = stab.push(offset(8, 0), 2000 + 1000);
  assert.equal(held.moved, false, "geser 8 m dalam jeda 2,5 dtk ditahan dulu");
  const moved = stab.push(offset(9, 0), 1000 + 2600);
  assert.equal(moved.moved, true, "sesudah jeda, titik tampil meluncur sekali");
  assert.ok(Math.abs(dist(moved) - 9) < 0.5);
  const big = stab.push(offset(60, 0), 1000 + 3000);
  assert.equal(big.moved, true, "lompatan besar >=25 m langsung diterima");
}

// 6) Chip akurasi hysteresis: tidak berkedip di sekitar batas
// meter, menajam halus sesudah bertahan, tidak pernah
// menampilkan <=4 m bila akurasi asli >4 m.
{
  const chip = createAccuracyDisplayStabilizer();
  assert.equal(chip.push(7.2), 8);
  assert.equal(chip.push(6.9), 8, "turun sesaat tidak mengubah chip");
  assert.equal(chip.push(7.1), 8);
  assert.equal(chip.push(6.4), 8, "melewati band sekali belum cukup");
  assert.equal(chip.push(6.3), 7, "bertahan 2 sampel: chip menajam satu angka");
  assert.equal(chip.push(6.8), 7, "naik sesaat tidak berkedip balik");
  assert.equal(chip.push(5.4), 7);
  assert.equal(chip.push(5.3), 6);
  const target = createAccuracyDisplayStabilizer();
  assert.equal(target.push(4.4), 5, "4,4 m tidak boleh tampil 4 m");
  assert.equal(target.push(4.1), 5);
  target.push(3.9);
  assert.equal(target.push(3.8), 4, "target tercapai asli baru tampil 4 m");
  assert.equal(target.push(4.3), 5, "kembali >4 m langsung jujur lagi");
}

// 7) Snap lengket: titik jalan sama dipertahankan selama
// estimasi dalam 28 m (tidak bolak-balik), lepas bila estimasi
// bergeser berarti, snap baru hanya masuk pada <=20 m.
{
  const road = { geocoded: true, street: "Jalan Anggrek", ...offset(10, 0) };
  const snap = createSnapStabilizer();
  const first = snap.push(offset(0, 0), road);
  assert.ok(first && Math.abs(dist(first) - 10) < 0.5, "snap masuk <=20 m");
  const live = snap.peek(offset(-6, 3));
  assert.ok(live && live.sticky, "estimasi bergeser kecil: snap dipertahankan");
  assert.equal(live.lat, first.lat);
  assert.equal(live.lon, first.lon);
  const again = snap.push(offset(2, -4), { geocoded: true, street: "Jalan Anggrek", ...offset(14, 2) });
  assert.equal(again.lat, first.lat, "hasil akhir tidak melompat ke titik jalan lain");
  assert.equal(snap.peek(offset(60, 0)), null, "estimasi jauh: snap lepas");
  const far = snap.push(offset(60, 0), road);
  assert.equal(far, null, "snap baru >20 m ditolak");
  const seeded = createSnapStabilizer({ initial: offset(10, 0) });
  assert.ok(seeded.peek(offset(0, 0))?.sticky, "seedSnap refine dipertahankan");
}

console.log("test-gps-estimator: SEMUA LULUS");
