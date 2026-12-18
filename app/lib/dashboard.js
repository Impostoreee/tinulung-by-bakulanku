// Penyimpanan dashboard pelanggan Tinulung — lokal di perangkat (localStorage),
// sama seperti artifact dashboard sebelumnya. PENTING: saldo di sini BELUM
// tersinkron otomatis dengan saldo toko Bakulanku yang live; jangan klaim
// sebaliknya di UI. Satu akun / satu nama Google / satu dompet adalah arah
// yang diputuskan, implementasi sinkron backend menyusul.
import { apiCacheClear, apiCacheSet } from "./api-cache.js";
import { refreshSessionShared } from "./session-refresh.js";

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

// Cache yang terikat akun (inspeksi #40): nama/email/nomor HP, saldo
// tampilan, pesanan + mutasi lokal, dan cache tampilan driver.
// Semuanya dibersihkan saat keluar / sesi server ternyata tamu /
// akun berganti — nomor HP akun sebelumnya tidak boleh tertinggal
// di HP bersama, dan sapaan tidak boleh memakai nama akun lama.
export const ACCOUNT_CACHE_KEYS = [
  "tinulung-session",
  "tinulung-account",
  "tinulung-wallet",
  "tinulung-orders",
  "tinulung-mutations",
  "tinulung-driver",
];
export function clearAccountCache() {
  for (const key of ACCOUNT_CACHE_KEYS) {
    try { localStorage.removeItem(key); } catch {}
  }
}
export function clearSession() {
  apiCacheClear();
  lastSync = null;
  clearAccountCache();
  notifySessionChanged();
}

// Tulis cache tampilan dari user server (GET /auth/me atau respons
// login). Bila identitasnya beda dari cache lama, cache akun lama
// dibersihkan dulu supaya data antar akun tidak tercampur.
export function setSessionFromUser(user, via = null) {
  if (!user) return;
  const prevSession = getSession();
  const prevAccount = getAccount();
  const sameIdentity =
    (user.id && prevSession?.id === user.id) ||
    (user.email && prevSession?.email === user.email) ||
    (user.phone && prevAccount?.hp === user.phone);
  if (!sameIdentity) clearAccountCache();
  writeJSON("tinulung-account", {
    name: user.name || "",
    email: user.email || "",
    hp: user.phone || "",
  });
  writeJSON("tinulung-session", {
    id: user.id || null,
    name: user.name || user.email || user.phone || "",
    email: user.email || "",
    role: user.role || "CUSTOMER",
    via: via || prevSession?.via || null,
  });
  notifySessionChanged();
}

let syncInFlight = null;
// Cache sinkronisasi sesi (performa 12 Des 2026): hook sesi jalan
// tiap pindah rute; hasil "signed-in" yang sama dipakai ulang
// 30 detik (identitas harus cocok dengan cache tampilan saat ini)
// supaya /auth/me tidak diambil ulang tiap navigasi. Hasil tamu
// tidak di-cache (login berikutnya harus langsung terbaca), dan
// clearSession() mengosongkannya. { force: true } untuk cek paksa.
let lastSync = null;
const SYNC_TTL_MS = 30000;
// Sinkronkan cache lokal dengan sesi server (inspeksi #36/#40):
// cookie sah tapi cache hilang -> cache diisi dari server (bukan
// dianggap tamu); access kedaluwarsa -> coba refresh sekali;
// benar-benar tamu -> cache akun dibersihkan. Kegagalan jaringan /
// 5xx -> "unknown", cache dibiarkan (jangan mengusir pelanggan sah
// hanya karena server sesaat tidak terjangkau).
// Mengembalikan { status: "signed-in" | "guest" | "unknown", user }.
// Panggilan bersamaan berbagi satu permintaan yang sama.
// Titik integrasi BerandaHome/QuickOrder: panggil fungsi ini (atau
// dengarkan event "tinulung-session-changed") sebelum membaca
// getSession()/getAccount() untuk sapaan.
export function syncSessionFromServer({ force = false } = {}) {
  if (!force && lastSync && Date.now() - lastSync.at < SYNC_TTL_MS) {
    const s = getSession();
    const same =
      (lastSync.user?.id && s?.id === lastSync.user.id) ||
      (lastSync.user?.email && s?.email === lastSync.user.email);
    if (same) return Promise.resolve({ status: "signed-in", user: lastSync.user });
  }
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    try {
      let res = await fetch("/api/tinulung/auth/me", { credentials: "include" });
      if (res.status === 401) {
        // Refresh bersama dengan apiFetch (session-refresh.js):
        // panggilan paralel berbagi satu rotasi, yang kalah
        // rotasi atomik server tidak menyimpulkan tamu.
        const outcome = await refreshSessionShared();
        if (outcome === "ok") {
          res = await fetch("/api/tinulung/auth/me", { credentials: "include" });
        } else {
          // Tab lain mungkin baru saja me-refresh (rotasi atomik:
          // hanya satu yang menang) — cek /me sekali lagi sebelum
          // menyimpulkan tamu dan membersihkan cache.
          await new Promise((r) => setTimeout(r, 300));
          res = await fetch("/api/tinulung/auth/me", { credentials: "include" });
        }
      }
      if (res.status === 401) {
        lastSync = null;
        clearSession();
        return { status: "guest", user: null };
      }
      if (!res.ok) return { status: "unknown", user: null };
      const raw = await res.json().catch(() => null);
      const user = raw?.data?.user ?? null;
      if (!user) return { status: "unknown", user: null };
      // Cache tampilan pelanggan hanya untuk CUSTOMER/DRIVER; sesi
      // ADMIN/MERCHANT tidak ditulis ke cache pelanggan.
      if (user.role === "CUSTOMER" || user.role === "DRIVER") {
        setSessionFromUser(user);
      }
      lastSync = { at: Date.now(), user };
      // Bagikan hasil /auth/me ke cache apiFetch supaya halaman
      // (mis. Profil) tidak mengambilnya ulang (performa 12 Des).
      apiCacheSet("/auth/me", {
        ok: true,
        status: 200,
        data: { user },
        error: null,
      });
      return { status: "signed-in", user };
    } catch {
      return { status: "unknown", user: null };
    } finally {
      syncInFlight = null;
    }
  })();
  return syncInFlight;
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
