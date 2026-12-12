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

// Kembalikan { pos } atau { error: "denied"|"timeout"|"unavailable"|
// "unsupported" }. geolocation bisa disuntik untuk uji node.
export function readPosition(geolocation) {
  const geo =
    geolocation ??
    (typeof navigator !== "undefined" ? navigator.geolocation : null);
  if (!geo || typeof geo.getCurrentPosition !== "function") {
    return Promise.resolve({ error: "unsupported" });
  }
  const attempt = (options) =>
    new Promise((resolve) => {
      geo.getCurrentPosition(
        (pos) => resolve({ pos }),
        (err) => resolve({ error: classifyGeoError(err) }),
        options,
      );
    });
  return (async () => {
    const first = await attempt(GEO_ATTEMPTS[0]);
    if (first.pos || first.error === "denied") return first;
    return attempt(GEO_ATTEMPTS[1]);
  })();
}
