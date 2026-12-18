// Klien API Tinulung — SATU tempat untuk semua jalur /api/tinulung/*.
// Kontrak NYATA (dibaca dari app/api/tinulung/* dan app/lib/tinulung-*.js,
// 10 Des 2026). Respons selalu envelope { ok: true, data } atau
// { ok: false, error, code } — apiFetch membuka envelope itu.
//
// Auth (SESI BACKEND — migrasi 002, 10 Des 2026):
//   Sesi dibuat di server (POST /auth/google, /auth/email, /auth/otp/verify,
//   /auth/admin) dan dikirim sebagai cookie httpOnly `tinulung_session` +
//   `tinulung_refresh`. fetch di sini memakai credentials: "include"
//   supaya cookie terkirim; JavaScript TIDAK PERNAH memegang token.
//   Header klaim lama (x-tinulung-user / x-tinulung-driver / x-admin-pin)
//   TIDAK LAGI dikirim — server mengabaikannya.
//   Bila API menjawab 401 karena access habis, apiFetch mencoba sekali
//   POST /auth/refresh lalu mengulang permintaan yang sama.
//   localStorage 'tinulung-session' / 'tinulung-driver' yang tersisa hanya
//   cache TAMPILAN (nama/email untuk header) — BUKAN bukti login.
//
// Jalur yang dipakai UI:
//   GET  /rides/history — riwayat (pelanggan/driver; ?status=)
//   GET  /orders/[id] — detail (menyertakan driver_location: posisi
//     terakhir driver + kesegaran GPS, untuk pelanggan hanya saat trip
//     aktif); PATCH { to_status, version }
//   POST /orders/[id]/cancel — batal + refund Saldo bila sudah dibayar
//   GET+POST /orders/[id]/chat — { messages: [...] } / { message };
//     GET menerima ?since=<ISO> (hanya pesan baru, polling cerdas)
//   GET  /orders/[id]/events?since= — event realtime sejak `since`
//     (chat:message / order:status / location:update) + snapshot
//     status & driver_location; dipakai fallback polling hook realtime
//   GET  /realtime/config — { provider, enabled, pusher: { key, cluster } }
//   POST /realtime/auth — otorisasi channel privat Pusher
//     { socket_id, channel_name } -> { auth }
//   POST /drivers — daftar { name, phone, email, vehicle_type,
//     vehicle_brand, vehicle_plate } -> { driver }
//   GET  /drivers?id= — profil driver sendiri
//   GET+POST /drivers/[id]/documents — GET status dokumen sendiri
//     (terbaru per jenis + alasan penolakan + masa berlaku); POST
//     upload file LANGSUNG saja (multipart JPG/PNG/WebP/PDF maks 5 MB,
//     tersimpan di Postgres; SIM/STNK wajib expires_at tidak lampau).
//     JSON { doc_type, file_url } dimatikan untuk driver (audit 12).
//   GET  /drivers/[id]/documents/[docId]/file — unduh file (driver
//     pemilik / admin saja; bukan URL publik).
//   GET  /drivers/me/earnings — pendapatan driver dari ledger
//     DRIVER_PAYABLE (total/hari ini/bulan ini + mutasi); hanya driver.
//   GET+POST /drivers/[id]/location — { lat, lng, is_online } /
//     { last_lat, last_lng, last_location_at, freshness, gps_age_seconds }
//   GET  /wallet — { balance } (ledger); POST /wallet — top-up
//     PENDING_GATEWAY (saldo TIDAK bertambah; gateway belum terhubung)
//   GET  /wallet/transactions — riwayat mutasi dompet dari server
//     (ledger, paginasi, ?ref_type=).
//   POST /ratings { order_id, stars, tags, comment, tip };
//     GET /ratings?order_id= — rating satu order
//   POST /sos { user_id, user_role, lat, lng, order_id? }
//   GET  /admin/drivers?status=PENDING — { drivers: [...docs_summary] }
//   GET  /admin/drivers/[id]/documents — dokumen lengkap satu driver.
//   POST /admin/drivers/[id]/documents/[docId]/review — review PER
//     DOKUMEN { status: APPROVED|REJECTED|EXPIRED, reason? } (REJECTED
//     wajib alasan); status driver diturunkan otomatis dari dokumen.
//   POST /admin/drivers/[id]/approve|reject — DEPRECATED (per-driver;
//     approve menolak bila dokumen belum lengkap; pakai review
//     per-dokumen). POST /admin/drivers/[id]/suspend — masih berlaku.
//   GET  /admin/overview — ringkasan server (order hari ini/per
//     status, driver online, pendapatan platform, SOS, dsb.).
//   GET  /admin/orders — order live { orders, pagination }
//   GET+POST /admin/tariff — { tariffs: [...] } /
//     { service_key, base_fare, per_km_rate, minimum_fare,
//       tier_threshold_km, per_km_rate_after_tier }
//   GET  /admin/sos — { sos_alerts: [...] };
//     POST /admin/sos/[id]/resolve
//
// CELAH KONTRAK (dilaporkan ke parent; UI menampilkan state jujur):
//   - Realtime WebSocket (Pusher) hanya aktif bila env Pusher diisi;
//     tanpa itu, chat & tracking memakai polling cerdas ke /events
//     (bukan WebSocket) — hook menampilkan "Diperbarui berkala".
//   - Penarikan pendapatan driver belum ada — dashboard driver
//     menampilkan catatan ledger + catatan jujur soal penarikan.
//   - Storage dokumen memakai bytea Postgres (backend 'db'); belum ada
//     backend object storage — lihat app/lib/tinulung-doc-storage.js.
// Bila API/DB belum live, pemanggil WAJIB menampilkan state kosong/
// loading yang jujur — jangan pernah menampilkan data palsu.

import { getDeviceSignals } from "./device-signals.js";
import { apiCacheClear, apiCacheGet, apiCacheSet } from "./api-cache.js";
import { refreshSessionShared } from "./session-refresh.js";

export { refreshSessionShared };

export const API_BASE = "/api/tinulung";

// Sesi benar-benar berakhir (401 setelah refresh dicoba): bersihkan
// cache akun dan arahkan masuk dengan jujur dari rute pelanggan
// terlindungi (inspeksi #40) — bukan tampil kosong. Rute publik dan
// portal driver/merchant/admin tidak diarahkan dari sini (portal
// punya layar masuknya sendiri).
const GUEST_OK_PREFIXES = [
  "/",
  "/masuk", "/daftar", "/dashboard/masuk", "/dashboard/daftar",
  "/ketentuan-layanan", "/kebijakan-privasi", "/tanya-jawab",
  "/lacak", "/driver", "/merchant", "/admin",
];
// Subdomain portal (middleware.js memetakan /X di host ini ke
// /driver/X resp. /merchant/X, jadi pathname mentah di portal
// TIDAK berawalan /driver|/merchant — mis. /dokumen di
// driver.tinulung.web.id). Tanpa kesadaran host, 401 di portal
// menghapus cache 'tinulung-driver' dan mengarahkan ke /masuk
// pelanggan (inspeksi 12 Des 2026: reload /dokumen kehilangan
// identitas driver). Host harus sama persis dengan PORTALS di
// middleware.js.
const PORTAL_HOSTS = ["driver.tinulung.web.id", "merchant.tinulung.web.id"];
const CUSTOMER_CACHE_KEYS = [
  "tinulung-session", "tinulung-account", "tinulung-wallet",
  "tinulung-orders", "tinulung-mutations",
];
// Rencana penanganan 401 (murni, supaya bisa diuji node):
//   - portal (subdomain portal, atau path /driver|/merchant di
//     host lain/pratinjau): cache driver/merchant TIDAK dihapus
//     (cache tampilan {id,name} + cabang merchant — bukan bukti
//     login; sumber kebenaran sesi tetap cookie + /auth/me) dan
//     TIDAK diarahkan ke /masuk pelanggan; layar masuk portal
//     yang menangani. Cache pelanggan tetap dibersihkan.
//   - domain utama: perilaku lama persis — semua cache termasuk
//     'tinulung-driver' dibersihkan, rute terlindungi diarahkan
//     ke /masuk, rute publik (GUEST_OK) tidak diarahkan.
export function sessionExpiredPlan(hostname, pathname) {
  const host = String(hostname ?? "").toLowerCase();
  const path = String(pathname ?? "/");
  const portal =
    PORTAL_HOSTS.includes(host) ||
    path === "/driver" || path.startsWith("/driver/") ||
    path === "/merchant" || path.startsWith("/merchant/");
  const guestOk = GUEST_OK_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
  return {
    portal,
    clearKeys: portal
      ? [...CUSTOMER_CACHE_KEYS]
      : [...CUSTOMER_CACHE_KEYS, "tinulung-driver"],
    redirectTo: !portal && !guestOk ? "/masuk" : null,
  };
}
let expiredRedirectDone = false;
function handleSessionExpired() {
  let plan;
  try {
    plan = sessionExpiredPlan(window.location.hostname, window.location.pathname);
  } catch {
    plan = sessionExpiredPlan("", "/");
  }
  try {
    for (const key of plan.clearKeys) {
      localStorage.removeItem(key);
    }
    window.dispatchEvent(new Event("tinulung-session-changed"));
    window.dispatchEvent(new Event("tinulung-session-expired"));
  } catch { /* abaikan */ }
  try {
    if (plan.redirectTo && !expiredRedirectDone) {
      expiredRedirectDone = true;
      window.location.replace(plan.redirectTo);
    }
  } catch { /* abaikan */ }
}

// Interval FALLBACK polling (dipakai hook realtime bila WebSocket /
// Pusher tidak tersedia; bila WS jalan, interval ini tidak dipakai).
export const CHAT_POLL_MS = 5000;
export const TRACK_POLL_MS = 10000;

// Ambil JSON dari API. Mengembalikan { ok, status, data, error }.
// data = isi envelope (sudah dibuka). error = "unavailable" bila fetch
// gagal (API belum live / offline), "not-configured" bila backend 503.
// Cookie sesi dikirim otomatis (credentials: "include"). Bila access
// token habis (401), coba refresh sekali lalu ulangi permintaan.
export const API_DEFAULT_TIMEOUT_MS = 30000;
// Body non-GET selalu membawa sinyal perangkat (anti fake-order).
// Server yang memvalidasi field ketat WAJIB mengizinkan-mengabaikan
// device_id/device_fingerprint (audit 3: PATCH profil driver dulu
// menolak ganti email/nomor dari UI karena field ini). Murni supaya
// kontrak klien-server ini bisa diuji node.
export function buildApiBody(method, body, signals = {}) {
  if (body == null) return null;
  return method === "GET" ? body : { ...signals, ...body };
}
// Jalur yang 401-nya boleh dicoba pulihkan lewat refresh sesi:
// semua endpoint non-auth, plus endpoint BACA auth (me/sessions/
// security). Endpoint auth lain (login, OTP, refresh itu sendiri,
// logout, reset) tidak pernah di-refresh supaya tidak berputar.
// Murni supaya bisa diuji node.
export function isRefreshablePath(path, method = "GET") {
  const p = String(path || "");
  if (!p.startsWith("/auth/")) return true;
  return method === "GET" && /^\/auth\/(me|sessions|security)(\?|$)/.test(p);
}

async function apiFetchRaw(path, { method = "GET", body = null, pin = null, headers = {}, timeoutMs = API_DEFAULT_TIMEOUT_MS } = {}) {
  // pin: parameter lama (kompat AdminPinGate & halaman /admin) — PIN admin
  // kini ditukar sesi lewat POST /auth/admin; nilainya TIDAK lagi dikirim.
  void pin;
  // Timeout UMUM (audit 12 Des 2026): default 30 detik untuk SEMUA
  // panggilan — sebelumnya hanya POST lokasi yang punya timeout,
  // panggilan lain (OTP, tahap trip, saldo) bisa menggantung tanpa
  // batas di jaringan buruk dan tombol terlihat mati. timeoutMs: 0
  // = tanpa timeout (hanya bila pemanggil sengaja). Timer menaungi
  // fetch + pembacaan body JSON, bukan header saja. Abort dilaporkan
  // jujur sebagai error "timeout", beda dari "unavailable".
  const fetchWithTimeout = async (url, init, parseJson = false) => {
    const run = async (signal) => {
      const res = await fetch(url, signal ? { ...init, signal } : init);
      if (!parseJson) return res;
      let raw = null;
      try { raw = await res.json(); } catch { raw = null; }
      return { res, raw };
    };
    if (!(timeoutMs > 0) || typeof AbortController === "undefined") {
      return run(null);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await run(controller.signal);
    } finally {
      clearTimeout(timer);
    }
  };
  const doFetch = async () => {
    try {
      const { res, raw } = await fetchWithTimeout(`${API_BASE}${path}`, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json", ...headers },
        body: body == null ? null : JSON.stringify(buildApiBody(method, body, getDeviceSignals())),
      }, true);
      return { res, raw, error: null };
    } catch (err) {
      const timedOut = err && (err.name === "AbortError" || err.name === "TimeoutError");
      return { res: null, raw: null, error: timedOut ? "timeout" : "unavailable" };
    }
  };
  let { res, raw, error: fetchError } = await doFetch();
  if (!res) return { ok: false, status: 0, data: null, error: fetchError || "unavailable" };
  // Sekali refresh lalu ulangi. Endpoint baca auth (me/sessions/
  // security) ikut di-refresh: sheet notifikasi memanggil
  // /auth/sessions tepat saat access kedaluwarsa, dan tanpa
  // refresh kelompok Keamanan gagal walau sesi sah (18 Des 2026).
  // Endpoint auth lain (login/otp/refresh/logout) tidak.
  if (res.status === 401 && isRefreshablePath(path, method)) {
    // SATU refresh bersama untuk semua panggilan paralel
    // (refreshSessionShared): rotasi refresh di server atomik —
    // hanya satu yang menang. Sebelumnya tiap 401 me-refresh
    // sendiri-sendiri; yang kalah menerima 401 lalu
    // handleSessionExpired melempar pelanggan sah ke /masuk
    // (klik lonceng Beranda 18 Des 2026 18:28 WIB, access
    // kedaluwarsa sesudah >60 menit login).
    const outcome = await refreshSessionShared(timeoutMs);
    if (outcome === "ok") {
      ({ res, raw, error: fetchError } = await doFetch());
      if (!res) return { ok: false, status: 0, data: null, error: fetchError || "unavailable" };
      if (res.status === 401) handleSessionExpired();
    } else if (outcome === "unauthorized") {
      // Refresh kita ditolak bisa berarti tab lain baru saja
      // me-refresh (rotasi atomik, kita yang kalah) dan cookie
      // baru sudah terpasang — ulangi permintaan sekali sebelum
      // menyimpulkan sesi berakhir. Sesi yang benar-benar dicabut
      // tetap 401 pada ulangan ini dan diarahkan masuk.
      await new Promise((r) => setTimeout(r, 300));
      ({ res, raw, error: fetchError } = await doFetch());
      if (!res) return { ok: false, status: 0, data: null, error: fetchError || "unavailable" };
      if (res.status === 401) handleSessionExpired();
    }
    // outcome "unavailable" (jaringan/5xx/timeout saat refresh):
    // jangan usir pelanggan sah hanya karena server sesaat tidak
    // terjangkau — kembalikan 401 awal, pemanggil menampilkan
    // keadaan gagal jujur + coba lagi.
  }
  if (res.status === 503) return { ok: false, status: 503, data: raw, error: "not-configured" };
  if (!res.ok) {
    const err = (raw && (raw.error || raw.message)) || `HTTP ${res.status}`;
    return { ok: false, status: res.status, data: raw, error: err };
  }
  // Buka envelope { ok: true, data }.
  const data = raw && typeof raw === "object" && "data" in raw ? raw.data : raw;
  return { ok: true, status: res.status, data, error: null };
}


// Cache GET bersama antar-rute (performa 12 Des 2026): pindah
// layanan (Beranda -> T-Bike -> T-Delivere -> Dompet) tidak lagi
// mengambil ulang saldo/poin/alamat/riwayat yang sama. TTL pendek
// + stale-while-revalidate untuk data tampilan; /auth/me TTL saja
// (tanpa SWR) dan bisa dipaksa segar dengan { fresh: true } untuk
// aksi sensitif. Permintaan GET yang sama yang sedang berjalan
// digabung jadi satu. Mutasi apa pun (non-GET: order, top-up,
// tukar poin, ubah profil, login/logout lewat apiFetch)
// mengosongkan cache sebelum + sesudah jalan.
const API_CACHE_TTL_MS = [
  [/^\/auth\/me$/, 30000, false],
  [/^\/wallet$/, 30000, true],
  [/^\/points$/, 30000, true],
  [/^\/places$/, 60000, true],
  [/^\/rides\/history\?page=1&limit=10$/, 15000, true],
];
const apiInFlight = new Map();
export function invalidateApiCache() {
  apiCacheClear();
}
export async function apiFetch(path, options = {}) {
  const method = options.method || "GET";
  if (method !== "GET" || options.body != null) {
    apiCacheClear();
    try {
      return await apiFetchRaw(path, options);
    } finally {
      apiCacheClear();
    }
  }
  const rule = API_CACHE_TTL_MS.find(([re]) => re.test(path));
  if (!options.fresh && rule) {
    const [, ttl, swr] = rule;
    const hit = apiCacheGet(path);
    if (hit) {
      const age = Date.now() - hit.at;
      if (age < ttl) return hit.result;
      if (swr && age < ttl * 4) {
        // Tampilkan data terakhir, segarkan di latar untuk
        // kunjungan berikutnya (kegagalan latar diabaikan).
        if (!apiInFlight.has(path)) {
          const refresh = apiFetchRaw(path, options)
            .then((r) => { if (r.ok) apiCacheSet(path, r); return r; })
            .catch(() => hit.result)
            .finally(() => apiInFlight.delete(path));
          apiInFlight.set(path, refresh);
        }
        return hit.result;
      }
    }
  }
  if (apiInFlight.has(path)) return apiInFlight.get(path);
  const request = apiFetchRaw(path, options)
    .then((r) => {
      if (rule && r.ok) apiCacheSet(path, r);
      return r;
    })
    .finally(() => apiInFlight.delete(path));
  apiInFlight.set(path, request);
  return request;
}

// Profil sesi dari server (GET /auth/me) — sumber kebenaran status login.
// Dipakai halaman yang butuh id driver / peran dari sesi (bukan localStorage).
export async function fetchMySession(fresh = false) {
  const r = await apiFetch("/auth/me", fresh ? { fresh: true } : {});
  return r.ok ? r.data?.user ?? null : null;
}

// ---- Identitas tampilan (cache localStorage, BUKAN bukti login) ----
// Dipakai header/menu untuk menampilkan nama. Auth API TIDAK PERNAH
// memakai nilai ini — sesi dibuktikan cookie httpOnly di server.
export function getCustomerIdentity() {
  try {
    const session = JSON.parse(localStorage.getItem("tinulung-session") || "null");
    const account = JSON.parse(localStorage.getItem("tinulung-account") || "null");
    if (!session?.email) return null;
    return {
      id: session.email,
      name: session.name || account?.name || null,
      phone: account?.hp || null,
    };
  } catch { return null; }
}
// DEPRECATED (migrasi 002): header klaim tidak lagi dikirim — server
// memakai cookie sesi. Dipertahankan supaya pemanggil lama tidak crash.
export function customerHeaders() {
  return {};
}

// Driver: cache tampilan { id, name } dari pendaftaran / masuk OTP.
// id dipakai sebagai parameter URL (/drivers/[id]/...) — BUKAN bukti login.
export function getDriverIdentity() {
  try {
    const raw = localStorage.getItem("tinulung-driver");
    const s = raw ? JSON.parse(raw) : null;
    if (!s?.id) return null;
    return { id: s.id, name: s.name || null };
  } catch { return null; }
}
// DEPRECATED (migrasi 002): lihat customerHeaders().
export function driverHeaders() {
  return {};
}

// Status order API → label Indonesia (status lokal lama "Menunggu driver"
// dipetakan ke SEARCHING agar komponen baru bisa dipakai di kedua sumber).
export const ORDER_STATUS_LABEL = {
  SEARCHING: "Mencari driver",
  SCHEDULED: "Terjadwal",
  ASSIGNED: "Driver ditemukan",
  ARRIVED: "Driver sudah tiba",
  IN_TRIP: "Dalam perjalanan",
  COMPLETED: "Selesai",
  CANCELLED: "Dibatalkan",
};

// Padanan English — ejaan mengikuti kamus batch pertama
// ("Order cancelled.", app/lib/i18n/dashboard.js).
export const ORDER_STATUS_LABEL_EN = {
  SEARCHING: "Finding a driver",
  SCHEDULED: "Scheduled",
  ASSIGNED: "Driver found",
  ARRIVED: "Driver has arrived",
  IN_TRIP: "On the way",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export function normalizeStatus(status) {
  if (!status) return null;
  if (status === "Menunggu driver") return "SEARCHING";
  if (status === "Dibatalkan") return "CANCELLED";
  if (status === "Selesai") return "COMPLETED";
  return String(status).toUpperCase();
}

// lang: "id" (default — pemanggil lama tanpa argumen tidak berubah) atau
// "en". Pemanggil yang sudah memakai useLanguage() dari batch pertama
// meneruskan lang aktif supaya label mengikuti bahasa yang dipilih.
// Sengaja TIDAK membaca localStorage di sini: pembacaan saat render akan
// membuat hasil server ('id') berbeda dengan hasil client ('en') dan
// memicu hydration mismatch.
export function statusLabel(status, lang = "id") {
  const n = normalizeStatus(status);
  const map = lang === "en" ? ORDER_STATUS_LABEL_EN : ORDER_STATUS_LABEL;
  return map[n] || status || "—";
}

// ---- Tahap merchant T-Food (Batch C) ----
// Order T-Food tetap berstatus SEARCHING selama tahap merchant; driver
// baru dicari setelah merchant_status READY. serializeOrder membawa
// merchant_status (PENDING/ACCEPTED/PREPARING/READY/REJECTED/EXPIRED,
// null untuk non-food), merchant_prep_minutes,
// merchant_respond_deadline, merchant_reject_reason
// (MENU_HABIS/WARUNG_TUTUP/TERLALU_RAMAI/LAINNYA/TIMEOUT), dan
// food_order { merchant_nama, items, total, note }.
// Helper ini menerima order bentuk API (snake_case) maupun hasil
// normalizeOrder Aktivitas (camelCase) supaya dipakai bersama oleh
// Aktivitas, kartu tawaran driver, dan admin.
export const MERCHANT_REJECT_REASON_LABEL = {
  MENU_HABIS: "menu habis",
  WARUNG_TUTUP: "warung tutup",
  TERLALU_RAMAI: "warung terlalu ramai",
  LAINNYA: "warung tidak bisa menerima pesanan",
  TIMEOUT: "warung tidak merespons",
};
export const MERCHANT_REJECT_REASON_LABEL_EN = {
  MENU_HABIS: "the menu sold out",
  WARUNG_TUTUP: "the eatery is closed",
  TERLALU_RAMAI: "the eatery is too busy",
  LAINNYA: "the eatery can't take the order",
  TIMEOUT: "the eatery didn't respond",
};

export function merchantRejectReasonLabel(reason, lang = "id") {
  const key = String(reason || "").toUpperCase();
  const map = lang === "en" ? MERCHANT_REJECT_REASON_LABEL_EN : MERCHANT_REJECT_REASON_LABEL;
  return map[key] || null;
}

// Status merchant ternormalisasi dari order (null = bukan order food /
// backend belum mengirim field-nya).
export function merchantStatusOf(order) {
  const raw = order?.merchant_status ?? order?.merchantStatus ?? null;
  return raw ? String(raw).toUpperCase() : null;
}

// Label tahap merchant untuk pelanggan/admin; null bila order tidak
// punya tahap merchant (non-food) sehingga pemanggil memakai
// statusLabel biasa. REJECTED/EXPIRED menghasilkan kalimat alasan
// sopan (dipakai pada order CANCELLED).
export function merchantStageLabel(order, lang = "id") {
  const ms = merchantStatusOf(order);
  if (!ms) return null;
  const en = lang === "en";
  const prepRaw = order?.merchant_prep_minutes ?? order?.merchantPrepMinutes ?? null;
  const prep = prepRaw != null && Number.isFinite(Number(prepRaw)) && Number(prepRaw) > 0
    ? Math.round(Number(prepRaw))
    : null;
  if (ms === "PENDING") return en ? "Waiting for the eatery to accept" : "Menunggu warung menerima";
  if (ms === "ACCEPTED" || ms === "PREPARING") {
    if (prep != null) return en ? `Eatery is preparing · ±${prep} min` : `Warung menyiapkan ±${prep} menit`;
    return en ? "Eatery is preparing your order" : "Warung menyiapkan pesananmu";
  }
  if (ms === "READY") return en ? "Ready — finding a driver" : "Siap — mencari driver";
  if (ms === "REJECTED" || ms === "EXPIRED") {
    const reason = merchantRejectReasonLabel(
      order?.merchant_reject_reason ?? order?.merchantRejectReason ?? (ms === "EXPIRED" ? "TIMEOUT" : null),
      lang,
    );
    if (en) return reason ? `Order cancelled — ${reason}` : "Order cancelled by the eatery";
    return reason ? `Pesanan dibatalkan — ${reason}` : "Pesanan dibatalkan warung";
  }
  return null;
}

// True selama order food masih di tahap merchant (driver BELUM dicari):
// PENDING/ACCEPTED/PREPARING. READY = driver mulai dicari.
export function isMerchantStage(order) {
  const ms = merchantStatusOf(order);
  return ms === "PENDING" || ms === "ACCEPTED" || ms === "PREPARING";
}

// Status saat chat / SOS / tracking aktif.
export const CHAT_ACTIVE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];
export function isTripActive(status) {
  return CHAT_ACTIVE_STATUSES.includes(normalizeStatus(status));
}

// Kesegaran GPS driver (acuan API: FRESH < 45 detik, STALE < 5 menit,
// EXPIRED >= 5 menit). Bila server mengirim freshness, pakai itu.
// lang: "id" (default) atau "en" — pemanggil meneruskan bahasa aktif
// (lihat statusLabel soal kenapa tidak membaca localStorage di sini).
// Catatan: FreshnessBadge (batch pertama) hanya memakai key + ageSec dan
// menerjemahkan labelnya sendiri; label di sini dipakai pemanggil lain.
export function gpsFreshness(updatedAt, serverFreshness = null, lang = "id") {
  if (!updatedAt) return { key: "EXPIRED", label: lang === "en" ? "Location not available yet" : "Lokasi belum tersedia", ageSec: null };
  const ageSec = Math.max(0, Math.round((Date.now() - new Date(updatedAt).getTime()) / 1000));
  const key = serverFreshness || (ageSec < 45 ? "FRESH" : ageSec < 300 ? "STALE" : "EXPIRED");
  const label = key === "FRESH" ? (lang === "en" ? "Live location" : "Lokasi terkini")
    : key === "STALE" ? (lang === "en" ? `Location ${ageSec} sec ago` : `Lokasi ${ageSec} dtk lalu`)
    : (lang === "en" ? `Location expired (${Math.floor(ageSec / 60)} min ago)` : `Lokasi kedaluwarsa (${Math.floor(ageSec / 60)} mnt lalu)`);
  return { key, label, ageSec };
}

// Nomor HP termasker ala API: +62812****0987 (5 digit awal + 4 akhir).
// Sudah termasker dari server tetap aman dilewatkan lagi (idempotent).
export function maskPhone(phone) {
  const digits = String(phone || "").replace(/[^0-9+]/g, "");
  if (digits.length < 8) return phone || "—";
  const clean = digits.startsWith("+") ? digits : `+${digits}`;
  return `${clean.slice(0, 6)}****${clean.slice(-4)}`;
}

// lang: "id" (default — pemanggil lama tanpa argumen tidak berubah) atau
// "en" (locale en-US). Pemanggil meneruskan bahasa aktif dari useLanguage()
// batch pertama; lihat statusLabel soal kenapa tidak membaca localStorage.
export function formatDateTime(iso, lang = "id") {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(lang === "en" ? "en-US" : "id-ID", {
      day: "numeric", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

// PIN admin: DEPRECATED (migrasi 002) — PIN kini ditukar sesi ADMIN lewat
// POST /auth/admin dan disimpan sebagai cookie httpOnly. Fungsi ini
// dipertahankan supaya AdminPinGate lama tidak crash; tidak menyimpan apa pun.
export function getAdminPin() {
  return "";
}
export function setAdminPin() {}

// Sesi driver: id + nama dari hasil pendaftaran (localStorage perangkat).
export function getDriverSession() {
  try {
    const raw = localStorage.getItem("tinulung-driver");
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
export function setDriverSession(s) {
  try {
    if (s) localStorage.setItem("tinulung-driver", JSON.stringify(s));
    else localStorage.removeItem("tinulung-driver");
  } catch {}
}

// Jenis dokumen driver: KTP, SIM, STNK, FOTO_KENDARAAN, FOTO_WAJAH wajib;
// SKCK opsional. FOTO_WAJAH = foto wajah/selfie driver — dipakai sebagai
// foto profil di halaman order live admin (dan syarat dispatch).
// SKCK opsional — selalu tulis jelas opsional di UI.
// label/note = Bahasa Indonesia (pemanggil lama tidak berubah);
// label_en/note_en = padanan English; halaman driver/admin yang sudah
// memakai useLanguage() batch pertama memilih berdasarkan lang aktif.
export const DRIVER_DOC_TYPES = [
  { id: "KTP", label: "KTP", label_en: "KTP", note: "Foto KTP yang masih berlaku.", note_en: "A photo of your valid KTP (ID card).", optional: false },
  { id: "SIM", label: "SIM", label_en: "SIM", note: "SIM C (motor) / SIM A (mobil), masih berlaku.", note_en: "SIM C (motorbike) / SIM A (car), still valid.", optional: false },
  { id: "STNK", label: "STNK", label_en: "STNK", note: "STNK kendaraan yang dipakai narik.", note_en: "STNK of the vehicle you use for rides.", optional: false },
  { id: "FOTO_KENDARAAN", label: "Foto kendaraan", label_en: "Vehicle photo", note: "Foto kendaraan tampak depan, plat terbaca.", note_en: "Front photo of the vehicle, plate clearly readable.", optional: false },
  { id: "FOTO_WAJAH", label: "Foto wajah", label_en: "Face photo", note: "Foto wajah/selfie terbaru, wajah terlihat jelas.", note_en: "Recent face photo/selfie, face clearly visible.", optional: false },
  { id: "SKCK", label: "SKCK", label_en: "SKCK", note: "Opsional — boleh dilampirkan bila ada, tidak wajib.", note_en: "Optional — attach it if you have one, not required.", optional: true },
];
