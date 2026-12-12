// Penjaga order murni (Paket B batch kritis, 11 Des 2026) — logika
// tanpa DB/sesi supaya bisa diuji skrip dan dipakai server + klien:
//
// #2 Matriks transisi PATCH /orders/[id] per peran. Sebelumnya PATCH
//    hanya memeriksa pihak order: pelanggan bisa mendorong ordernya
//    sendiri ASSIGNED -> ARRIVED -> IN_TRIP -> COMPLETED (poin +
//    bagi dana Saldo tanpa perjalanan) dan batal melewati cek
//    version. Pemanggil nyata PATCH ini HANYA dashboard driver
//    (ARRIVED/IN_TRIP/COMPLETED); pelanggan membatalkan lewat
//    POST /orders/[id]/cancel, merchant lewat
//    POST /merchants/me/orders/[id]/action, admin read-only
//    (requireCustomerOrDriver menolak ADMIN/MERCHANT dengan 403
//    sebelum sampai sini). Matriks di bawah tidak melebarkan
//    kewenangan siapa pun dari jalur yang sudah ada:
//      CUSTOMER (pemilik)      : CANCELLED saja, dari
//                                SCHEDULED/SEARCHING/ASSIGNED/ARRIVED.
//      DRIVER (yang ditugaskan): ARRIVED dari ASSIGNED,
//                                IN_TRIP dari ARRIVED,
//                                COMPLETED dari IN_TRIP.
//                                (Batal oleh driver tetap lewat
//                                POST /cancel seperti sebelumnya.)
//      Target SEARCHING/ASSIGNED/SCHEDULED tidak pernah sah lewat
//      PATCH — itu milik dispatch/aktivasi terjadwal.
//    Target di luar kewenangan peran -> ROLE (403); target sah untuk
//    peran tapi status asal salah -> INVALID (409).
//
// #3 Kewajaran jarak: jarak klaim klien (distance_km, dari rute
//    TomTom di klien) tidak dipercaya membabi buta. Lantai =
//    jarak garis lurus total jemput -> stop(s) -> tujuan
//    (haversine antar titik berurutan). Rute jalan nyata tidak
//    pernah lebih pendek dari garis lurus, jadi klaim jauh di
//    bawah garis lurus = manipulasi/pin salah. Toleransi lantai:
//    klaim >= min(0,85 x lurus, lurus - 0,5 km) — yang lebih
//    longgar dari keduanya, supaya perjalanan pendek tidak
//    dihukum persentase (lurus 1 km -> lantai 0,5 km) dan
//    perjalanan jauh tidak dihukum selisih mutlak (lurus 100 km
//    -> lantai 85 km). Kelonggaran ini menampung pembulatan
//    klien (0,1 km) + jitter geocoding pin.
//    Plafon kewajaran: klaim <= max(2,5 x lurus, lurus + 3 km).
//    Klaim membengkak bukan cuma merugikan pelanggan sendiri —
//    diskon voucher dihitung dari tarif, jadi tarif karangan
//    bisa menguras subsidi voucher; 2,5x menampung rute memutar
//    pedesaan yang wajar. Tarif tetap dihitung dari jarak klaim
//    yang lolos (bukan diganti garis lurus diam-diam).
//
// #4 Idempotency: klien membuat UUID per NIAT order. Kunci yang
//    sama dipakai ulang selama sidik jari niat (rute/layanan/isi)
//    tidak berubah — termasuk sesudah dispatch gagal atau respons
//    POST hilang di jaringan — dan diganti baru bila niat berubah
//    berarti. Server menyimpan kunci terikat pelanggan (migrasi
//    042, unik per customer_id) dan mengembalikan order yang sama
//    untuk kunci yang sama, jadi Saldo tidak terpotong dua kali.

export const ORDER_ROLE_TRANSITIONS = {
  CUSTOMER: {
    CANCELLED: ["SCHEDULED", "SEARCHING", "ASSIGNED", "ARRIVED"],
  },
  DRIVER: {
    ARRIVED: ["ASSIGNED"],
    IN_TRIP: ["ARRIVED"],
    COMPLETED: ["IN_TRIP"],
  },
};

// { ok: true } | { ok: false, reason: "ROLE" | "INVALID" }
export function checkRoleTransition(role, fromStatus, toStatus) {
  const targets = ORDER_ROLE_TRANSITIONS[role];
  if (!targets || !Object.prototype.hasOwnProperty.call(targets, toStatus)) {
    return { ok: false, reason: "ROLE" };
  }
  if (!targets[toStatus].includes(fromStatus)) {
    return { ok: false, reason: "INVALID" };
  }
  return { ok: true };
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Total garis lurus antar titik berurutan [{lat, lng}, ...] dalam km.
// Titik tidak valid -> NaN (pemanggil menolak, bukan meloloskan).
export function straightLineKm(points) {
  if (!Array.isArray(points) || points.length < 2) return NaN;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const lat1 = Number(a?.lat);
    const lng1 = Number(a?.lng);
    const lat2 = Number(b?.lat);
    const lng2 = Number(b?.lng);
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return NaN;
    total += haversineKm(lat1, lng1, lat2, lng2);
  }
  return total;
}

export const DISTANCE_FLOOR_RATIO = 0.85;
export const DISTANCE_FLOOR_SLACK_KM = 0.5;
export const DISTANCE_CEIL_RATIO = 2.5;
export const DISTANCE_CEIL_SLACK_KM = 3;

// { ok, floorKm, ceilKm } — ok=false bila klaim di bawah lantai
// atau di atas plafon, atau angka mana pun tidak masuk akal.
export function checkDistanceClaim(claimKm, straightKm) {
  const claim = Number(claimKm);
  const straight = Number(straightKm);
  if (!Number.isFinite(claim) || claim <= 0 || !Number.isFinite(straight) || straight < 0) {
    return { ok: false, floorKm: NaN, ceilKm: NaN };
  }
  const floorKm = Math.max(
    0,
    Math.min(DISTANCE_FLOOR_RATIO * straight, straight - DISTANCE_FLOOR_SLACK_KM),
  );
  const ceilKm = Math.max(
    DISTANCE_CEIL_RATIO * straight,
    straight + DISTANCE_CEIL_SLACK_KM,
  );
  return { ok: claim >= floorKm && claim <= ceilKm, floorKm, ceilKm };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidIdempotencyKey(key) {
  return typeof key === "string" && UUID_RE.test(key.trim());
}

// Kunci untuk satu niat order: pakai ulang kunci sebelumnya selama
// sidik jari niat sama; sidik jari berubah -> UUID baru. prev =
// { key, fingerprint } | null. makeUuid disuntik supaya bisa diuji.
export function idempotencyKeyForIntent(prev, fingerprint, makeUuid) {
  if (prev && prev.key && prev.fingerprint === fingerprint) {
    return { key: prev.key, fingerprint, reused: true };
  }
  return { key: makeUuid(), fingerprint, reused: false };
}

// ---------- Jalur A perbaikan bug T-Merchant (12 Des 2026) ----------
//
// #1 QRIS order belum live: settleOrderPayment tidak mengkredit
//    siapa pun untuk order QRIS (invoice + callback pembayaran
//    order belum ada), jadi order QRIS = makanan/antar tanpa
//    bayar. Server menolak payment_method QRIS untuk SEMUA order
//    (settle-nya nol di semua layanan) sampai invoice+callback
//    live. Ini TIDAK menyentuh jalur QRIS sah lain di luar order:
//    tip driver QRIS + top-up Saldo QRIS punya invoice Duitku +
//    callback sendiri (tinulung-gateway.js) dan tetap jalan.
//    Nyalakan kembali hanya bersama invoice+callback order.
export const QRIS_ORDER_PAYMENT_AVAILABLE = false;
export const ORDER_PAYMENT_METHODS = ["Tunai", "QRIS", "Saldo"];
export const ORDER_PAYMENT_METHODS_AVAILABLE = QRIS_ORDER_PAYMENT_AVAILABLE
  ? ORDER_PAYMENT_METHODS
  : ORDER_PAYMENT_METHODS.filter((m) => m !== "QRIS");

// { ok: true } | { ok: false, reason: "INVALID" | "QRIS_UNAVAILABLE" }
export function checkOrderPaymentMethod(method) {
  if (!ORDER_PAYMENT_METHODS.includes(method)) {
    return { ok: false, reason: "INVALID" };
  }
  if (method === "QRIS" && !QRIS_ORDER_PAYMENT_AVAILABLE) {
    return { ok: false, reason: "QRIS_UNAVAILABLE" };
  }
  return { ok: true };
}

// #3 Batal sesudah dimasak: pelanggan tidak boleh membatalkan
//    sendiri order T-Food yang sudah diterima warung
//    (ACCEPTED/PREPARING/READY) — makanan sudah/sedang dibuat,
//    pembatalan lewat CS/admin. Sebelum ACCEPTED (PENDING /
//    non-food) perilaku lama. Admin tidak dibatasi fungsi ini.
export const MERCHANT_ACCEPTED_STATUSES = ["ACCEPTED", "PREPARING", "READY"];
export function customerCancelBlockedByMerchant(order) {
  return MERCHANT_ACCEPTED_STATUSES.includes(order?.merchant_status);
}

// #8 Spam order: batas order aktif per pelanggan + laju pembuatan
//    order. Ditegakkan di dalam transaksi insert sesudah kunci
//    baris user (serial per pelanggan), dihitung dari
//    tinulung_orders sendiri — tanpa tabel/migrasi baru. Order
//    batal ikut terhitung di jendela laju (spam buat-batal),
//    replay idempotency tidak (dikembalikan sebelum cek ini).
//    Angka: 5 order aktif bersamaan (cukup untuk keluarga +
//    terjadwal), 10 order baru per 10 menit.
export const MAX_ACTIVE_ORDERS_PER_CUSTOMER = 5;
export const ORDER_RATE_LIMIT_MAX = 10;
export const ORDER_RATE_LIMIT_WINDOW_MINUTES = 10;
export const ACTIVE_ORDER_STATUSES = [
  "SCHEDULED",
  "SEARCHING",
  "ASSIGNED",
  "ARRIVED",
  "IN_TRIP",
];

// { ok: true } | { ok: false, reason: "ACTIVE_LIMIT" | "RATE_LIMIT" }
export function checkOrderSpam({ activeCount, recentCount } = {}) {
  if (Number(activeCount) >= MAX_ACTIVE_ORDERS_PER_CUSTOMER) {
    return { ok: false, reason: "ACTIVE_LIMIT" };
  }
  if (Number(recentCount) >= ORDER_RATE_LIMIT_MAX) {
    return { ok: false, reason: "RATE_LIMIT" };
  }
  return { ok: true };
}

// #8 Batas item/qty/total aman int: kolom uang order
//    (total_fare, merchant_*, goods_estimate) bertipe int
//    Postgres (maks 2.147.483.647) — total di atas itu sebelumnya
//    meledak jadi 500 saat insert. Plafon Rp1 miliar jauh di atas
//    order warung/antar wajar dan aman untuk semua kolom int +
//    penjumlahan komponennya. Item: maks 50 menu berbeda, qty
//    per menu 99 (aturan lama), total qty 500.
export const MAX_ORDER_TOTAL_RUPIAH = 1_000_000_000;
export const MAX_FOOD_DISTINCT_ITEMS = 50;
export const MAX_FOOD_QTY_PER_ITEM = 99;
export const MAX_FOOD_TOTAL_QTY = 500;
export const MAX_ORDER_DURATION_MIN = 7 * 24 * 60;

export function isSafeOrderTotalRupiah(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 && n <= MAX_ORDER_TOTAL_RUPIAH;
}

// Normalisasi item T-Food dari klien: gabung menu_id duplikat
// (qty dijumlah — duplikat tidak bisa melewati batas per menu),
// tegakkan batas item/qty. Harga TIDAK dinilai di sini (DB yang
// menentukan, di route). Hasil { ok: true, items } |
// { ok: false, reason: "ITEMS_REQUIRED" | "ITEM_INVALID" |
//   "TOO_MANY_ITEMS" | "QTY_TOO_LARGE" }.
export function normalizeFoodItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, reason: "ITEMS_REQUIRED" };
  }
  const byMenu = new Map();
  for (const it of rawItems) {
    const menuId = String(it?.menu_id ?? "").trim();
    const qty = Number(it?.qty);
    if (!menuId || !Number.isInteger(qty) || qty <= 0) {
      return { ok: false, reason: "ITEM_INVALID" };
    }
    byMenu.set(menuId, (byMenu.get(menuId) || 0) + qty);
  }
  if (byMenu.size > MAX_FOOD_DISTINCT_ITEMS) {
    return { ok: false, reason: "TOO_MANY_ITEMS" };
  }
  let totalQty = 0;
  const items = [];
  for (const [menu_id, qty] of byMenu) {
    if (qty > MAX_FOOD_QTY_PER_ITEM) {
      return { ok: false, reason: "QTY_TOO_LARGE" };
    }
    totalQty += qty;
    items.push({ menu_id, qty });
  }
  if (totalQty > MAX_FOOD_TOTAL_QTY) {
    return { ok: false, reason: "QTY_TOO_LARGE" };
  }
  return { ok: true, items };
}
