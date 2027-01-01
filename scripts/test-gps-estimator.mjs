import assert from "node:assert";
import { createGpsEstimator, snapToRoadPoint, distanceMeters } from "../app/lib/tomtom.js";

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

console.log("test-gps-estimator: SEMUA LULUS");
