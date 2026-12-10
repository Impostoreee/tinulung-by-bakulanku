// Klien API Tinulung — SATU tempat untuk semua jalur /api/tinulung/*.
// Kontrak NYATA (dibaca dari app/api/tinulung/* dan app/lib/tinulung-*.js,
// 10 Des 2026). Respons selalu envelope { ok: true, data } atau
// { ok: false, error, code } — apiFetch membuka envelope itu.
//
// Auth (belum ada sesi backend — identitas diklaim klien, anti-IDOR di
// tiap route; TODO sebelum go-live: ganti JWT HttpOnly / sesi DB):
//   pelanggan: header x-tinulung-user: {"id","name","phone"}
//     id = email akun sesi lokal (tinulung-session), satu-satunya
//     pengenal stabil yang dimiliki pelanggan hari ini.
//   driver: header x-tinulung-driver: {"id","name"} (id dari pendaftaran)
//   admin: header x-admin-pin (env TINULUNG_ADMIN_PIN; bila env belum
//     diset, endpoint admin menjawab 503).
//
// Jalur yang dipakai UI:
//   GET  /rides/history — riwayat (pelanggan/driver; ?status=)
//   GET  /orders/[id] — detail; PATCH { to_status, version }
//   POST /orders/[id]/cancel — batal + refund Saldo bila sudah dibayar
//   GET+POST /orders/[id]/chat — { messages: [...] } / { message }
//   POST /drivers — daftar { name, phone, email, vehicle_type,
//     vehicle_brand, vehicle_plate } -> { driver }
//   GET  /drivers?id= — profil driver sendiri
//   GET+POST /drivers/[id]/documents — metadata { doc_type, file_url }
//     (POST saja; TIDAK ada GET status dokumen untuk driver)
//   GET+POST /drivers/[id]/location — { lat, lng, is_online } /
//     { last_lat, last_lng, last_location_at, freshness, gps_age_seconds }
//   GET  /wallet — { balance } (ledger); POST /wallet — top-up
//     PENDING_GATEWAY (saldo TIDAK bertambah; gateway belum terhubung)
//   POST /ratings { order_id, stars, tags, comment, tip };
//     GET /ratings?order_id= — rating satu order
//   POST /sos { user_id, user_role, lat, lng, order_id? }
//   GET  /admin/drivers?status=PENDING — { drivers: [...docs_summary] }
//   POST /admin/drivers/[id]/approve|reject|suspend — PER DRIVER
//     (bukan per dokumen; dokumen hanya terlihat statusnya di docs_summary)
//   GET  /admin/orders — order live { orders, pagination }
//   GET+POST /admin/tariff — { tariffs: [...] } /
//     { service_key, base_fare, per_km_rate, minimum_fare }
//   GET  /admin/sos — { sos_alerts: [...] };
//     POST /admin/sos/[id]/resolve
//
// CELAH KONTRAK (dilaporkan ke parent; UI menampilkan state jujur):
//   - Tidak ada GET status dokumen untuk driver (hanya admin yang bisa
//     melihat docs_summary) dan tidak ada storage file — upload langsung
//     belum bisa; halaman dokumen memakai tautan file.
//   - Tidak ada endpoint lokasi driver untuk pelanggan — pelacakan live
//     posisi driver belum bisa; DriverTracker menampilkan rute + status.
//   - Tidak ada endpoint pendapatan driver (ledger) — dashboard driver
//     menampilkan catatan jujur sampai endpoint tersedia.
//   - Tidak ada GET /admin/overview — overview dihitung dari tiga list.
// Bila API/DB belum live, pemanggil WAJIB menampilkan state kosong/
// loading yang jujur — jangan pernah menampilkan data palsu.

export const API_BASE = "/api/tinulung";

export const CHAT_POLL_MS = 5000;
export const TRACK_POLL_MS = 10000;

// Ambil JSON dari API. Mengembalikan { ok, status, data, error }.
// data = isi envelope (sudah dibuka). error = "unavailable" bila fetch
// gagal (API belum live / offline), "not-configured" bila backend 503.
export async function apiFetch(path, { method = "GET", body = null, pin = null, headers = {} } = {}) {
  const allHeaders = { "Content-Type": "application/json", ...headers };
  if (pin) allHeaders["x-admin-pin"] = pin;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: allHeaders,
      body: body == null ? null : JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, data: null, error: "unavailable" };
  }
  let raw = null;
  try { raw = await res.json(); } catch { raw = null; }
  if (res.status === 503) return { ok: false, status: 503, data: raw, error: "not-configured" };
  if (!res.ok) {
    const err = (raw && (raw.error || raw.message)) || `HTTP ${res.status}`;
    return { ok: false, status: res.status, data: raw, error: err };
  }
  // Buka envelope { ok: true, data }.
  const data = raw && typeof raw === "object" && "data" in raw ? raw.data : raw;
  return { ok: true, status: res.status, data, error: null };
}

// ---- Identitas sesi (localStorage perangkat) ----
// Pelanggan: sesi dashboard { name, email } + akun { hp }.
// id = email (pengenal stabil sementara; TODO: id backend / JWT).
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
export function customerHeaders() {
  const id = getCustomerIdentity();
  return id ? { "x-tinulung-user": JSON.stringify(id) } : {};
}

// Driver: sesi pendaftaran { id, name }.
export function getDriverIdentity() {
  try {
    const raw = localStorage.getItem("tinulung-driver");
    const s = raw ? JSON.parse(raw) : null;
    if (!s?.id) return null;
    return { id: s.id, name: s.name || null };
  } catch { return null; }
}
export function driverHeaders() {
  const id = getDriverIdentity();
  return id ? { "x-tinulung-driver": JSON.stringify(id) } : {};
}

// Status order API → label Indonesia (status lokal lama "Menunggu driver"
// dipetakan ke SEARCHING agar komponen baru bisa dipakai di kedua sumber).
export const ORDER_STATUS_LABEL = {
  SEARCHING: "Mencari driver",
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

// PIN admin: sessionStorage saja (hilang saat tab ditutup).
export function getAdminPin() {
  try { return sessionStorage.getItem("tinulung-admin-pin") || ""; } catch { return ""; }
}
export function setAdminPin(pin) {
  try {
    if (pin) sessionStorage.setItem("tinulung-admin-pin", pin);
    else sessionStorage.removeItem("tinulung-admin-pin");
  } catch {}
}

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
