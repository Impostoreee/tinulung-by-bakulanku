// Pembacaan GPS driver yang jujur soal sebab gagal (12 Des 2026).
//
// Bug lapangan: ketuk power tidak pernah memunculkan prompt izin
// lokasi dan selalu berakhir pesan generik. Sebabnya gabungan:
// timeout hanya 8 detik, maximumAge 0 (posisi cache ditolak), tanpa
// enableHighAccuracy, dan kode error dibuang sehingga penolakan izin
// per-situs, GPS dingin (mode pesawat/dalam ruangan), dan browser
// tanpa geolocation terlihat sama persis.
//
// Strategi: percobaan pertama cepat menerima posisi cache ≤60 detik
// (memicu prompt izin dalam gestur ketuk), bila gagal bukan karena
// izin ditolak, percobaan kedua akurasi tinggi timeout 20 detik.
export function classifyGeoError(err) {
  if (!err) return "unavailable";
  if (err.code === 1) return "denied"; // PERMISSION_DENIED
  if (err.code === 3) return "timeout"; // TIMEOUT
  return "unavailable"; // POSITION_UNAVAILABLE / lain
}

export const GEO_ATTEMPTS = [
  { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
  { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
];

// Watchdog keseluruhan (12 Des 2026): Safari kadang TIDAK PERNAH
// memanggil callback sukses/gagal getCurrentPosition (prompt izin
// ditutup/diabaikan, izin diubah di tengah permintaan). Tanpa
// watchdog promise menggantung selamanya: locating tetap true,
// tombol power disabled, ketukan berikutnya diam tanpa bubble
// sampai halaman dimuat ulang. 35 detik = di atas timeout dua
// percobaan (10 + 20 detik) + kelonggaran.
export const GEO_WATCHDOG_MS = 35000;

// Fix kasar: akurasi >100 m. Akurasi tidak diketahui (null) dianggap
// kasar supaya percobaan akurasi tinggi tetap jalan.
export const GEO_COARSE_ACCURACY_METERS = 100;
export function fixAccuracyMeters(pos) {
  const a = Number(pos?.coords?.accuracy);
  return Number.isFinite(a) && a > 0 ? a : null;
}
export function isCoarseFix(pos) {
  const a = fixAccuracyMeters(pos);
  return a == null || a > GEO_COARSE_ACCURACY_METERS;
}
// Fix cache yang masih segar (<=60 detik, sama dengan maximumAge
// percobaan pertama) diterima apa adanya walau kasar: menunggu
// akurasi tinggi di mode pesawat/dalam ruangan makan ±12 detik
// "Mencari lokasi..." sebelum ONLINE (video 12 Des 2026 putaran
// 4). Ketepatan diperbaiki heartbeat berikutnya di latar.
export const GEO_FRESH_FIX_MS = 60000;
export function fixAgeMs(pos, now = Date.now()) {
  const t = Number(pos?.timestamp);
  return Number.isFinite(t) && t > 0 ? Math.max(0, now - t) : null;
}
export function isFreshFix(pos, now = Date.now()) {
  const age = fixAgeMs(pos, now);
  return age != null && age <= GEO_FRESH_FIX_MS;
}
export function pickMoreAccurate(a, b) {
  const aa = fixAccuracyMeters(a) ?? Infinity;
  const bb = fixAccuracyMeters(b) ?? Infinity;
  return bb < aa ? b : a;
}

// Kembalikan { pos } atau { error: "denied"|"timeout"|"unavailable"|
// "unsupported" }. geolocation + watchdogMs bisa disuntik untuk uji
// node. Watchdog menang -> { error: "timeout" } (bubble GPS belum
// dapat sinyal), pemanggil selalu bisa reset locating di finally.
export function readPosition(geolocation, { watchdogMs = GEO_WATCHDOG_MS } = {}) {
  const geo =
    geolocation ??
    (typeof navigator !== "undefined" ? navigator.geolocation : null);
  if (!geo || typeof geo.getCurrentPosition !== "function") {
    return Promise.resolve({ error: "unsupported" });
  }
  const attempt = (options) =>
    new Promise((resolve) => {
      try {
        geo.getCurrentPosition(
          (pos) => resolve({ pos }),
          (err) => resolve({ error: classifyGeoError(err) }),
          options,
        );
      } catch {
        resolve({ error: "unavailable" });
      }
    });
  const run = (async () => {
    const first = await attempt(GEO_ATTEMPTS[0]);
    if (first.error === "denied") return first;
    // Akurasi (audit 12 Des 2026): fix cache kasar (>100 m, mis.
    // triangulasi menara) dulu langsung diterima — driver ONLINE di
    // titik yang meleset ratusan meter dan dispatch salah jarak.
    // Fix kasar -> coba akurasi tinggi; hasil yang lebih akurat
    // menang, gagal = fix pertama tetap dipakai (tidak lebih buruk).
    if (first.pos && (!isCoarseFix(first.pos) || isFreshFix(first.pos))) return first;
    const second = await attempt(GEO_ATTEMPTS[1]);
    if (second.pos && first.pos) {
      return { pos: pickMoreAccurate(first.pos, second.pos) };
    }
    return second.pos ? second : first.pos ? first : second;
  })();
  if (!(watchdogMs > 0)) return run;
  let timer = null;
  const watchdog = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ error: "timeout" }), watchdogMs);
  });
  return Promise.race([run, watchdog]).finally(() => clearTimeout(timer));
}
