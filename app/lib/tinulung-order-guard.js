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
