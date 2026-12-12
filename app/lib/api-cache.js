// Cache klien bersama antar-rute (performa 12 Des 2026).
// Modul kecil terpisah supaya lib/dashboard.js (sinkronisasi sesi)
// dan lib/tinulung-api.js (apiFetch) berbagi cache yang sama tanpa
// impor melingkar dan tanpa menarik seluruh klien API ke portal.
//
// Aturan: hanya hasil GET sukses yang disimpan, kunci menyertakan
// identitas tampilan saat ini (id/email sesi pelanggan + id driver
// dari localStorage) supaya data akun sebelumnya tidak pernah
// tampil sesudah ganti akun di HP yang sama. Semua mutasi
// (non-GET lewat apiFetch) mengosongkan cache — saldo/poin/
// riwayat sesudah transaksi/order selalu diambil segar.
const store = new Map();

export function apiCacheIdentity() {
  try {
    const session = JSON.parse(localStorage.getItem("tinulung-session") || "null");
    const driver = JSON.parse(localStorage.getItem("tinulung-driver") || "null");
    return `${session?.id || session?.email || ""}|${driver?.id || ""}`;
  } catch {
    return "";
  }
}

export function apiCacheGet(path) {
  const entry = store.get(`${apiCacheIdentity()} ${path}`);
  return entry || null; // { at, result }
}

export function apiCacheSet(path, result) {
  store.set(`${apiCacheIdentity()} ${path}`, { at: Date.now(), result });
}

export function apiCacheClear() {
  store.clear();
}
