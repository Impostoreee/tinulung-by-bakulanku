// Peringatan login device di kategori Info (Andrea 18 Des 2026
// 19:16 WIB): HANYA peringatan ini yang terhapus otomatis setelah
// 7 hari. Transaksi, Promo, dan pengumuman Info tidak diberi
// kedaluwarsa otomatis (jendela tayang pengumuman yang Andrea atur
// sendiri di Admin tetap berlaku apa adanya).
//
// Batas tepat: tampil sampai umur 7x24 jam, sesudah itu hilang dari
// panel notifikasi. Data sesi di Keamanan Akun tidak dihapus —
// yang kedaluwarsa hanya peringatannya di panel.
//
// "Perangkat lain" dinilai dari label perangkat hasil parse
// user_agent (satu-satunya sinyal perangkat yang tersimpan):
// sesi sekarang tidak pernah diperingatkan, sesi berlabel sama
// dengan sesi sekarang dianggap perangkat yang sama (login ulang
// di HP/browser yang sama tidak mengulang peringatan), dan sesi
// berlabel sama digabung jadi satu peringatan terbaru.

export const LOGIN_NOTIF_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function tsOf(value) {
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? 0 : t;
}

// Daftar peringatan login yang masih berlaku pada `now`,
// terbaru dulu, satu per label perangkat.
export function loginNotifications(sessions, now = Date.now()) {
  const list = Array.isArray(sessions) ? sessions : [];
  const currentDevice = list.find((s) => s && s.is_current)?.device || null;
  const seenDevices = new Set();
  return list
    .filter((s) => {
      if (!s || s.is_current || s.revoked) return false;
      const ts = tsOf(s.created_at);
      if (!ts) return false;
      const age = now - ts;
      if (age < 0 || age > LOGIN_NOTIF_TTL_MS) return false;
      if (currentDevice && s.device === currentDevice) return false;
      return true;
    })
    .sort((a, b) => tsOf(b.created_at) - tsOf(a.created_at))
    .filter((s) => {
      const key = s.device || s.id;
      if (seenDevices.has(key)) return false;
      seenDevices.add(key);
      return true;
    });
}

// Titik belum-dilihat mengikuti aturan yang sama: login yang
// sudah lewat 7 hari tidak memicu titik.
export function hasUnseenLogin(sessions, seenTs, now = Date.now()) {
  return loginNotifications(sessions, now).some(
    (s) => tsOf(s.created_at) > (Number(seenTs) || 0),
  );
}
