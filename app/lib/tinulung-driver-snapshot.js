// Snapshot Beranda driver (bug video 12 Des 2026): kembali dari
// halaman Dokumen = dashboard remount penuh; state awal
// online=false/avatar inisial/chip "Hari ini —"/gps null tampil
// sampai SEMUA endpoint loadAll selesai, jadi driver yang sedang
// ONLINE terlihat OFFLINE. Snapshot kecil di localStorage
// menghidrasi tampilan terakhir seketika; server tetap sumber
// kebenaran dan menimpa begitu respons tiba.
//
// Kejujuran status: online+gps hanya dipercaya 150 detik (jendela
// auto-offline server) sejak snapshot disimpan — lebih lama dari
// itu status bisa sudah disapu server, jadi tidak diklaim online.
// Angka hari ini + foto wajah + nama boleh lebih lama (sehari),
// tetap ditimpa data server.
export const DRIVER_SNAPSHOT_KEY = "tinulung-driver-home-v1";
export const SNAPSHOT_ONLINE_TTL_MS = 150_000;
export const SNAPSHOT_DAY_TTL_MS = 24 * 60 * 60 * 1000;
// Saldo/pendapatan/riwayat/pesan snapshot hanya dipercaya 15 menit
// (audit 12 Des 2026: sebelumnya 24 jam — saldo kemarin tampil
// seolah saldo sekarang). earned_today hanya hari WIB yang sama.
export const SNAPSHOT_MONEY_TTL_MS = 15 * 60 * 1000;
function jakartaDateKey(ms) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(ms));
  } catch { return null; }
}

export function buildDriverSnapshot({ driverId, online, gps, earnedToday, facePhotoUrl, name, earnings, trips, chats }, now = Date.now()) {
  if (!driverId) return null;
  return {
    driver_id: String(driverId),
    online: online === true,
    gps: gps && Number.isFinite(Number(gps.lat)) && Number.isFinite(Number(gps.lng))
      ? { lat: Number(gps.lat), lng: Number(gps.lng), bearing: gps.bearing ?? null, updated_at: gps.updated_at || null }
      : null,
    earned_today: earnedToday != null && Number.isFinite(Number(earnedToday)) ? Number(earnedToday) : null,
    face_photo_url: facePhotoUrl || null,
    name: name || null,
    earnings: earnings && typeof earnings === "object" ? earnings : null,
    trips: Array.isArray(trips) ? trips.slice(0, 20) : [],
    chats: Array.isArray(chats) ? chats.slice(0, 50) : [],
    saved_at: now,
  };
}

// Snapshot mentah (objek hasil JSON.parse) -> keadaan awal aman
// untuk driver ini, atau null bila tidak cocok/kedaluwarsa total.
export function usableDriverSnapshot(raw, driverId, now = Date.now()) {
  if (!raw || typeof raw !== "object" || !driverId) return null;
  if (String(raw.driver_id || "") !== String(driverId)) return null;
  const savedAt = Number(raw.saved_at);
  if (!Number.isFinite(savedAt) || now - savedAt > SNAPSHOT_DAY_TTL_MS) return null;
  const fresh = now - savedAt <= SNAPSHOT_ONLINE_TTL_MS;
  const moneyFresh = now - savedAt <= SNAPSHOT_MONEY_TTL_MS;
  const sameDay = jakartaDateKey(savedAt) != null &&
    jakartaDateKey(savedAt) === jakartaDateKey(now);
  return {
    online: fresh && raw.online === true,
    gps: fresh && raw.gps && Number.isFinite(Number(raw.gps.lat)) && Number.isFinite(Number(raw.gps.lng))
      ? { lat: Number(raw.gps.lat), lng: Number(raw.gps.lng), bearing: raw.gps.bearing ?? null, updated_at: raw.gps.updated_at || null, freshness: null }
      : null,
    earned_today: sameDay && raw.earned_today != null && Number.isFinite(Number(raw.earned_today)) ? Number(raw.earned_today) : null,
    face_photo_url: raw.face_photo_url || null,
    name: raw.name || null,
    earnings: moneyFresh && raw.earnings && typeof raw.earnings === "object" ? raw.earnings : null,
    trips: moneyFresh && Array.isArray(raw.trips) ? raw.trips : [],
    chats: moneyFresh && Array.isArray(raw.chats) ? raw.chats : [],
  };
}

export function readDriverSnapshot(driverId) {
  try {
    const raw = JSON.parse(window.localStorage.getItem(DRIVER_SNAPSHOT_KEY) || "null");
    return usableDriverSnapshot(raw, driverId);
  } catch {
    return null;
  }
}

export function writeDriverSnapshot(snapshot) {
  try {
    if (snapshot) window.localStorage.setItem(DRIVER_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {}
}
