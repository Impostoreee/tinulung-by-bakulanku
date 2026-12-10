// Penyimpanan dashboard pelanggan Tinulung — lokal di perangkat (localStorage),
// sama seperti artifact dashboard sebelumnya. PENTING: saldo di sini BELUM
// tersinkron otomatis dengan saldo toko Bakulanku yang live; jangan klaim
// sebaliknya di UI. Satu akun / satu nama Google / satu dompet adalah arah
// yang diputuskan, implementasi sinkron backend menyusul.
export const GOOGLE_CLIENT_ID =
  "984234102176-0ppu0v7o6oqj1olrh0hqed5dj4t5po68.apps.googleusercontent.com";

export const TOPUP_MIN = 10000;
export const TOPUP_MAX = 500000;

export function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
export function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function getAccount() {
  return readJSON("tinulung-account", null);
}
export function getSession() {
  return readJSON("tinulung-session", null);
}
export function setSession(session) {
  writeJSON("tinulung-session", session);
  notifySessionChanged();
}
export function clearSession() {
  try { localStorage.removeItem("tinulung-session"); } catch {}
  notifySessionChanged();
}
// Beri tahu semua menu (header, sidebar, drawer, menu bawah) bahwa status
// login berubah — event "storage" saja tidak cukup, karena login/logout
// terjadi di tab yang sama dan event itu hanya jalan antar-tab.
export function notifySessionChanged() {
  try { window.dispatchEvent(new Event("tinulung-session-changed")); } catch {}
}
export function getBalance() {
  const v = readJSON("tinulung-wallet", 0);
  return typeof v === "number" && v >= 0 ? v : 0;
}
export function setBalance(v) {
  writeJSON("tinulung-wallet", v);
}
export function getOrders() {
  return readJSON("tinulung-orders", []);
}
// Tujuan terakhir dari riwayat pesanan, untuk tombol "Riwayat
// perjalanan" di sheet pesan. Mengembalikan [{ label, lat, lon }] —
// lat/lon bisa null untuk pesanan lama yang belum menyimpan koordinat.
export function getRecentDestinations() {
  const seen = new Set();
  const out = [];
  for (const o of getOrders()) {
    const label = (o && o.tujuan) || "";
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({
      label,
      lat: typeof o.tujuanLat === "number" ? o.tujuanLat : null,
      lon: typeof o.tujuanLon === "number" ? o.tujuanLon : null,
    });
    if (out.length >= 5) break;
  }
  return out;
}
export function getMutations() {
  return readJSON("tinulung-mutations", []);
}
export function addMutation(entry) {
  const list = getMutations();
  list.unshift({ id: "M" + Date.now(), at: new Date().toISOString(), ...entry });
  writeJSON("tinulung-mutations", list.slice(0, 100));
}

export function decodeGoogleJwt(idToken) {
  try {
    const payload = idToken.split(".")[1];
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(decodeURIComponent(escape(json)));
  } catch {
    return null;
  }
}
