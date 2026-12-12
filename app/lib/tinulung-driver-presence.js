// Kesegaran GPS + kehadiran online driver (klaster C poin 4, 12 Des 2026).
// Murni tanpa DB supaya bisa dipakai server (dispatch, endpoint lokasi)
// DAN klien (heartbeat dashboard) dengan angka yang sama persis.
//
// Penyelarasan: heartbeat ONLINE mengirim lokasi tiap ~10 detik,
// jendela dispatch 45 detik (sebelumnya heartbeat 30 detik vs jendela
// 15 detik — driver ONLINE rutin terlihat "basi" oleh dispatch dan
// tidak pernah ditawari order). Beban: per driver online ±6 GET +
// ±4 POST per menit; jumlah driver saat ini sedikit, dan POST hanya
// dikirim bila lokasi terakhir sudah >10 detik (saat trip, loop 10
// detik dashboard yang mengirim, heartbeat diam).
export const GPS_FRESH_SECONDS = 45;
export const GPS_STALE_SECONDS = 300; // EXPIRED >= 5 menit (label lama)
// GPS berhenti >150 detik saat ONLINE tanpa trip aktif -> server
// menandai driver offline (auto-offline jujur). Driver dengan trip
// aktif TIDAK di-offline-kan otomatis (trip tidak boleh putus karena
// GPS); status online-nya tetap, hanya lokasinya yang basi.
export const AUTO_OFFLINE_SECONDS = 150;
export const HEARTBEAT_INTERVAL_MS = 10000;
// Heartbeat hanya POST bila lokasi terakhir lebih tua dari ini.
export const HEARTBEAT_SEND_AFTER_SECONDS = 10;
// Kegagalan heartbeat berturut-turut sebelum UI menandai bermasalah.
export const HEARTBEAT_FAIL_WARN_AFTER = 3;

export function gpsAgeSeconds(lastLocationAt, nowMs = Date.now()) {
  if (!lastLocationAt) return null;
  const t = new Date(lastLocationAt).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((nowMs - t) / 1000));
}

export function gpsFreshness(lastLocationAt, nowMs = Date.now()) {
  const age = gpsAgeSeconds(lastLocationAt, nowMs);
  if (age == null) return { freshness: "EXPIRED", gps_age_seconds: null };
  if (age < GPS_FRESH_SECONDS) return { freshness: "FRESH", gps_age_seconds: age };
  if (age < GPS_STALE_SECONDS) return { freshness: "STALE", gps_age_seconds: age };
  return { freshness: "EXPIRED", gps_age_seconds: age };
}

// Keputusan heartbeat klien dari satu hasil cek lokasi server.
// expectedOnline = UI mengira driver ONLINE. Mengembalikan:
//  - "auto_offline": server sudah menandai offline (GPS berhenti lama)
//    padahal UI mengira online — UI harus mengaku offline.
//  - "stale": masih online di server tapi lokasi melewati jendela
//    dispatch — driver tidak akan ditawari order, beri peringatan.
//  - "ok": segar / memang offline sesuai UI.
export function presenceState({ expectedOnline, serverOnline, lastLocationAt, nowMs = Date.now() }) {
  if (expectedOnline && serverOnline !== true) return "auto_offline";
  if (serverOnline === true) {
    const age = gpsAgeSeconds(lastLocationAt, nowMs);
    if (age == null || age >= GPS_FRESH_SECONDS) return "stale";
  }
  return "ok";
}
