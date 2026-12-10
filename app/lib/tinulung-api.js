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
//     (terbaru per jenis + alasan penolakan); POST upload file LANGSUNG
//     (multipart JPG/PNG/WebP/PDF maks 5 MB, tersimpan di Postgres)
//     atau metadata JSON { doc_type, file_url } (kompat lama).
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

export const API_BASE = "/api/tinulung";

// Interval FALLBACK polling (dipakai hook realtime bila WebSocket /
// Pusher tidak tersedia; bila WS jalan, interval ini tidak dipakai).
export const CHAT_POLL_MS = 5000;
export const TRACK_POLL_MS = 10000;

// Ambil JSON dari API. Mengembalikan { ok, status, data, error }.
// data = isi envelope (sudah dibuka). error = "unavailable" bila fetch
// gagal (API belum live / offline), "not-configured" bila backend 503.
// Cookie sesi dikirim otomatis (credentials: "include"). Bila access
// token habis (401), coba refresh sekali lalu ulangi permintaan.
export async function apiFetch(path, { method = "GET", body = null, pin = null, headers = {} } = {}) {
  // pin: parameter lama (kompat AdminPinGate & halaman /admin) — PIN admin
  // kini ditukar sesi lewat POST /auth/admin; nilainya TIDAK lagi dikirim.
  void pin;
  const doFetch = async () => {
    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json", ...headers },
        body: body == null ? null : JSON.stringify(body),
      });
    } catch {
      return { ok: false, status: 0, data: null, error: "unavailable" };
    }
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    return { res, raw };
  };
  let { res, raw } = await doFetch();
  if (!res) return { ok: false, status: 0, data: null, error: "unavailable" };
  // Sekali refresh lalu ulangi — kecuali untuk endpoint auth sendiri.
  if (res.status === 401 && !path.startsWith("/auth/")) {
    try {
      const refreshed = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        credentials: "include",
      });
      if (refreshed.ok) {
        ({ res, raw } = await doFetch());
      }
    } catch {
      /* refresh gagal -> kembalikan 401 awal */
    }
    if (!res) return { ok: false, status: 0, data: null, error: "unavailable" };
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

// Profil sesi dari server (GET /auth/me) — sumber kebenaran status login.
// Dipakai halaman yang butuh id driver / peran dari sesi (bukan localStorage).
export async function fetchMySession() {
  const r = await apiFetch("/auth/me");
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

export function normalizeStatus(status) {
  if (!status) return null;
  if (status === "Menunggu driver") return "SEARCHING";
  if (status === "Dibatalkan") return "CANCELLED";
  if (status === "Selesai") return "COMPLETED";
  return String(status).toUpperCase();
}

export function statusLabel(status) {
  const n = normalizeStatus(status);
  return ORDER_STATUS_LABEL[n] || status || "—";
}

// Status saat chat / SOS / tracking aktif.
export const CHAT_ACTIVE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];
export function isTripActive(status) {
  return CHAT_ACTIVE_STATUSES.includes(normalizeStatus(status));
}

// Kesegaran GPS driver (acuan API: FRESH < 15 detik, STALE < 5 menit,
// EXPIRED >= 5 menit). Bila server mengirim freshness, pakai itu.
export function gpsFreshness(updatedAt, serverFreshness = null) {
  if (!updatedAt) return { key: "EXPIRED", label: "Lokasi belum tersedia", ageSec: null };
  const ageSec = Math.max(0, Math.round((Date.now() - new Date(updatedAt).getTime()) / 1000));
  const key = serverFreshness || (ageSec < 15 ? "FRESH" : ageSec < 300 ? "STALE" : "EXPIRED");
  const label = key === "FRESH" ? "Lokasi terkini"
    : key === "STALE" ? `Lokasi ${ageSec} dtk lalu`
    : `Lokasi kedaluwarsa (${Math.floor(ageSec / 60)} mnt lalu)`;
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

export function formatDateTime(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("id-ID", {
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

// Jenis dokumen driver: KTP, SIM, STNK, FOTO_KENDARAAN wajib;
// SKCK opsional — selalu tulis jelas opsional di UI.
export const DRIVER_DOC_TYPES = [
  { id: "KTP", label: "KTP", note: "Foto KTP yang masih berlaku.", optional: false },
  { id: "SIM", label: "SIM", note: "SIM C (motor) / SIM A (mobil), masih berlaku.", optional: false },
  { id: "STNK", label: "STNK", note: "STNK kendaraan yang dipakai narik.", optional: false },
  { id: "FOTO_KENDARAAN", label: "Foto kendaraan", note: "Foto kendaraan tampak depan, plat terbaca.", optional: false },
  { id: "SKCK", label: "SKCK", note: "Opsional — boleh dilampirkan bila ada, tidak wajib.", optional: true },
];
