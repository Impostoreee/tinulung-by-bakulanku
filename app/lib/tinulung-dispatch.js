// Logika dispatch Tinulung (pola Kawai0511, implementasi nyata di Postgres).
// - Kelayakan ketat: driver APPROVED, dokumen KTP+SIM+STNK+FOTO_KENDARAAN+FOTO_WAJAH
//   semuanya APPROVED dan belum kedaluwarsa (SIM/STNK wajib tanggal;
//   dokumen lama tanpa tanggal hanya selama masa tenggang migrasi 052).
//   semua APPROVED & belum kedaluwarsa, kendaraan aktif, is_online,
//   GPS FRESH (last_location_at < 45 detik — selaras heartbeat ONLINE
//   10 detik, lihat tinulung-driver-presence.js), tidak ada order aktif.
// - Radius melebar bertahap 1500 -> 3000 -> 5000 m (Madiun Raya antar-kabupaten).
// - Ranking deterministik: ETA jemput -> jarak -> kesegaran GPS -> lama idle
//   -> driver id (tie-breaker).
// - Offer 30 detik; kandidat habis -> order TETAP SEARCHING untuk
//   sementara: sweep (tinulung-searching-sweep.js) menawarkan ulang
//   ke kandidat berikutnya, dan baru membatalkan otomatis setelah
//   SEARCHING_TIMEOUT_MINUTES tanpa driver (refund penuh).
// - Gerbang saldo di tawaran (temuan kritis 1): driver yang saldo
//   efektif dompet + bonusnya tidak menutup potongan order ini
//   (commissionDueForOrder, gerbang yang sama dengan accept) TIDAK
//   ditawari — tawaran yang pasti ditolak gerbang accept hanya
//   membuang 30 detik pencarian pelanggan.
import {
  query,
  haversineMeters,
  orderAppFee,
  driverBalanceSnapshot,
} from "./tinulung-helpers.js";
import { resolveServiceKey, getCommissionPercent } from "./tinulung-fare.js";
import {
  commissionDueForOrder,
  driverBalanceGate,
} from "./tinulung-driver-balance.js";
import {
  SERVICE_VEHICLE_TYPES,
  REQUIRED_DRIVER_DOCS,
} from "./tinulung-accept-eligibility.js";
import { GPS_FRESH_SECONDS, AUTO_OFFLINE_SECONDS } from "./tinulung-driver-presence.js";
import { DOC_EXPIRY_ELIGIBLE_SQL } from "./tinulung-doc-expiry.js";

export const OFFER_TIMEOUT_SECONDS = 30;
// Batas pencarian driver: order SEARCHING yang bisa di-dispatch
// (non-food, atau T-Food yang warungnya sudah READY) dan belum dapat
// driver selama ini dibatalkan otomatis oleh sweep
// (tinulung-searching-sweep.js) dengan refund penuh + voucher
// kembali. Ubah angka ini saja untuk mengubah batasnya.
export const SEARCHING_TIMEOUT_MINUTES = 10;
export { GPS_FRESH_SECONDS, AUTO_OFFLINE_SECONDS };
export const DISPATCH_RADII_METERS = [1500, 3000, 5000];

// Siapa boleh MEMICU dispatch satu order lewat endpoint publik
// POST /api/tinulung/dispatch (temuan audit 10). Sebelumnya rute
// hanya menolak pelanggan bukan pemilik; sesi DRIVER lolos tanpa
// pemeriksaan apa pun, jadi driver mana pun bisa memicu dispatch
// (tawaran ke driver lain + expire merchant PENDING) order orang
// lain berulang-ulang. Yang berhak hanya: ADMIN, pelanggan
// PEMILIK order, dan MERCHANT yang punya akses ke outlet order
// itu (merchantAccess = hasil resolveMerchantAccess untuk
// order.merchant_id, null bila tidak punya akses). Driver tidak
// pernah berhak lewat endpoint ini — pemicu sah driver/sistem
// berjalan internal tanpa endpoint ini: sweep SEARCHING, cron
// aktivasi terjadwal, merchant READY, driver menolak tawaran,
// dan requeue driver-cancel semuanya memanggil offerNextCandidate
// langsung di server. Keputusan murni supaya bisa diuji tanpa DB.
export function dispatchTriggerDecision({ role, userId, merchantAccess } = {}, order) {
  if (!order) return { ok: false, reason: "NOT_FOUND" };
  if (role === "ADMIN") return { ok: true, reason: "ADMIN" };
  if (
    role === "CUSTOMER" &&
    userId != null &&
    String(order.customer_id) === String(userId)
  ) {
    return { ok: true, reason: "ORDER_OWNER" };
  }
  if (
    role === "MERCHANT" &&
    order.merchant_id != null &&
    merchantAccess &&
    String(merchantAccess.id) === String(order.merchant_id)
  ) {
    return { ok: true, reason: "ORDER_MERCHANT" };
  }
  return { ok: false, reason: "FORBIDDEN" };
}
const REQUIRED_DOCS = REQUIRED_DRIVER_DOCS;
// Kecepatan asumsi untuk ETA: 30 km/jam = 500 m/menit.
const METERS_PER_MINUTE = 500;

// Tandai tawaran OFFERED yang sudah kedaluwarsa sebagai TIMEOUT.
// SKIP LOCKED: tawaran yang sedang dijawab driver (baris attempt
// terkunci transaksi respond, yang lalu menunggu kunci baris order
// yang mungkin sedang kita pegang) tidak ditunggu — transaksi
// respond itu sendiri yang memfinalkan status attempt-nya, dan
// menunggu di sini bisa deadlock (kita pegang order, dia pegang
// attempt). Attempt terkunci yang terlewat tetap tidak bisa
// diterima sesudah order berubah status (gerbang respond).
export async function expireStaleAttempts(client, orderId) {
  await client.query(
    `UPDATE tinulung_dispatch_attempts
        SET status = 'TIMEOUT', responded_at = now()
      WHERE id IN (
        SELECT id FROM tinulung_dispatch_attempts
         WHERE order_id = $1 AND status = 'OFFERED'
           AND COALESCE(expires_at, offered_at + interval '${OFFER_TIMEOUT_SECONDS} seconds') < now()
         FOR UPDATE SKIP LOCKED
      )`,
    [orderId],
  );
}

// Auto-offline jujur (klaster C poin 4): driver ONLINE tanpa trip
// aktif yang GPS-nya berhenti > AUTO_OFFLINE_SECONDS ditandai offline
// di server, supaya status online tidak berbohong (tab ditutup /
// izin lokasi dicabut / HP mati). Driver dengan trip aktif TIDAK
// disentuh. Dipanggil oportunistik dari jalur yang memang membaca
// kehadiran driver (dispatch, endpoint lokasi, daftar online) —
// tanpa cron baru. Mengembalikan id driver yang baru di-offline-kan.
export async function sweepStaleOnlineDrivers(client, driverId = null) {
  const { rows } = await client.query(
    `UPDATE tinulung_drivers d
        SET is_online = false, updated_at = now()
      WHERE d.is_online = true
        AND ($1::uuid IS NULL OR d.id = $1)
        AND (d.last_location_at IS NULL
             OR d.last_location_at < now() - interval '${AUTO_OFFLINE_SECONDS} seconds')
        AND NOT EXISTS (
          SELECT 1 FROM tinulung_orders o
           WHERE o.driver_id = d.id
             AND o.status IN ('ASSIGNED', 'ARRIVED', 'IN_TRIP')
        )
      RETURNING d.id`,
    [driverId],
  );
  return rows.map((r) => r.id);
}

async function findEligibleDrivers(client, orderId, serviceKey) {
  // T-Bike Comfort HANYA didispatch ke driver MOTOR dengan
  // vehicle_category = 'comfort' (motor besar: NMAX, PCX, Aerox, ADV,
  // Vario 160, dsb.). Layanan lain memakai kelayakan yang sama seperti
  // sebelumnya. CATATAN: kolom vehicle_category ditambahkan migrasi 011 —
  // migrasi HARUS sudah jalan sebelum deploy ini (pola yang sama seperti
  // migrasi 007–010).
  // Jenis kendaraan per layanan (Andrea 11 Des 2026): T-Delivere besar
  // hanya ke driver dengan kendaraan sejenis (Pickup/Box/Van/Engkel/
  // CDD/Fuso); Delivere Motor/Mobil/Hemat ke MOTOR/MOBIL sejenis.
  // T-Car: Mobil Hemat ke semua driver MOBIL (Biasa + XL), Mobil XL
  // HANYA ke driver MOBIL + vehicle_category 'xl' (kelas mobil, 11 Des
  // 2026 — pola sama seperti T-Bike Comfort di atas). T-Bike biasa ke
  // semua driver MOTOR. null = tanpa filter.
  const comfortOnly = serviceKey === "bike_comfort";
  const xlOnly = serviceKey === "xl";
  const vehicleTypes = SERVICE_VEHICLE_TYPES[serviceKey] ?? null;
  const { rows } = await client.query(
    `SELECT d.id, d.name, d.vehicle_type, d.vehicle_brand, d.vehicle_plate,
            d.vehicle_category,
            d.last_lat, d.last_lng, d.last_location_at, d.last_idle_at
       FROM tinulung_drivers d
      WHERE d.status = 'APPROVED'
        AND d.is_online = true
        AND d.last_lat IS NOT NULL AND d.last_lng IS NOT NULL
        AND d.last_location_at >= now() - interval '${GPS_FRESH_SECONDS} seconds'
        AND ($2::boolean IS FALSE OR (d.vehicle_type = 'MOTOR' AND d.vehicle_category = 'comfort'))
        AND ($6::boolean IS FALSE OR (d.vehicle_type = 'MOBIL' AND d.vehicle_category = 'xl'))
        AND ($5::text[] IS NULL OR d.vehicle_type = ANY ($5::text[]))
        AND NOT EXISTS (
          SELECT 1 FROM tinulung_orders o
           WHERE o.driver_id = d.id
             AND o.status IN ('ASSIGNED', 'ARRIVED', 'IN_TRIP')
        )
        AND NOT EXISTS (
          SELECT 1 FROM tinulung_dispatch_attempts a
           WHERE a.order_id = $1 AND a.driver_id = d.id
        )
        AND (
          SELECT COUNT(*) FROM (
            SELECT DISTINCT ON (doc_type) doc_type, status, expires_at, expiry_grace_until
              FROM tinulung_driver_documents
             WHERE driver_id = d.id
             ORDER BY doc_type, created_at DESC
          ) latest
          WHERE latest.doc_type = ANY ($3::text[])
            AND latest.status = 'APPROVED'
            AND ${DOC_EXPIRY_ELIGIBLE_SQL}
        ) = $4`,
    [orderId, comfortOnly, REQUIRED_DOCS, REQUIRED_DOCS.length, vehicleTypes, xlOnly],
  );
  return rows;
}

// Saring kandidat yang saldo efektif dompet + bonusnya tidak
// menutup potongan order ini — gerbang yang persis sama dengan
// accept (driverBalanceGate atas commissionDueForOrder; reserve
// payout REQUESTED mengurangi saldo efektif). Potongan <= 0
// (subsidi voucher) tidak menyaring siapa pun. Snapshot dibaca
// berurutan pada klien transaksi yang sama (kandidat layak biasanya
// sedikit; satu klien pg tidak untuk query bersamaan).
async function filterByBalanceGate(client, order, serviceKey, eligible) {
  if (eligible.length === 0) return eligible;
  const due = commissionDueForOrder(order, {
    commissionPct: await getCommissionPercent(serviceKey, client),
    appFee: orderAppFee(order),
  });
  if (due.amount <= 0) return eligible;
  const passed = [];
  for (const driver of eligible) {
    const balances = await driverBalanceSnapshot(client, driver.id);
    const gate = driverBalanceGate({
      wallet: balances.wallet,
      bonus: balances.bonus,
      payoutReserve: balances.payout_reserve,
      required: due.amount,
    });
    if (gate.can_accept) passed.push(driver);
  }
  return passed;
}

// Cari kandidat terbaik untuk satu order dan buat tawaran OFFERED.
// Mengembalikan null bila tidak ada kandidat (order tetap SEARCHING).
// `client` = koneksi transaksi (atau pool query).
export async function offerNextCandidate(client, order) {
  await sweepStaleOnlineDrivers(client);
  await expireStaleAttempts(client, order.id);
  const serviceKey = resolveServiceKey(order.service_type, order.variant);
  // findEligibleDrivers sudah mengecualikan driver yang PERNAH
  // ditawari order ini (NOT EXISTS attempts) — driver yang menolak /
  // timeout pada putaran sebelumnya tidak ditawari lagi untuk order
  // yang sama. Filter saldo di atasnya: yang saldonya tidak menutup
  // potongan tidak menerima tawaran (dan belum punya attempt, jadi
  // sweep berikutnya boleh menawarinya bila saldonya sudah cukup).
  const eligible = await filterByBalanceGate(
    client,
    order,
    serviceKey,
    await findEligibleDrivers(client, order.id, serviceKey),
  );
  const now = Date.now();
  const scored = eligible
    .map((d) => {
      const distanceMeters = haversineMeters(
        Number(order.pickup_lat),
        Number(order.pickup_lng),
        Number(d.last_lat),
        Number(d.last_lng),
      );
      const gpsAgeSeconds = Math.max(
        0,
        Math.round((now - new Date(d.last_location_at).getTime()) / 1000),
      );
      const idleSeconds = d.last_idle_at
        ? Math.max(0, Math.round((now - new Date(d.last_idle_at).getTime()) / 1000))
        : 0;
      return {
        driver: d,
        distanceMeters: Math.round(distanceMeters),
        etaMinutes: Math.max(1, Math.round(distanceMeters / METERS_PER_MINUTE)),
        gpsAgeSeconds,
        idleSeconds,
      };
    })
    .sort((a, b) =>
      a.etaMinutes !== b.etaMinutes
        ? a.etaMinutes - b.etaMinutes
        : a.distanceMeters !== b.distanceMeters
          ? a.distanceMeters - b.distanceMeters
          : a.gpsAgeSeconds !== b.gpsAgeSeconds
            ? a.gpsAgeSeconds - b.gpsAgeSeconds
            : a.idleSeconds !== b.idleSeconds
              ? b.idleSeconds - a.idleSeconds // idle lebih lama menang
              : String(a.driver.id).localeCompare(String(b.driver.id)),
    );

  for (const radius of DISPATCH_RADII_METERS) {
    const within = scored.filter((c) => c.distanceMeters <= radius);
    if (within.length === 0) continue;
    const best = within[0];
    const expiresAt = new Date(now + OFFER_TIMEOUT_SECONDS * 1000);
    // Savepoint: indeks unik satu-OFFERED-per-order (migrasi 046) —
    // panggilan dispatch bersamaan yang kalah balapan tidak boleh
    // menggagalkan transaksi pemanggil; order sudah ditawari pihak lain.
    await client.query("SAVEPOINT dispatch_offer");
    let rows;
    try {
      ({ rows } = await client.query(
        `INSERT INTO tinulung_dispatch_attempts
           (order_id, driver_id, status, offered_at, expires_at)
         VALUES ($1, $2, 'OFFERED', now(), $3)
         RETURNING *`,
        [order.id, best.driver.id, expiresAt.toISOString()],
      ));
      await client.query("RELEASE SAVEPOINT dispatch_offer");
    } catch (err) {
      if (err.code !== "23505") throw err;
      await client.query("ROLLBACK TO SAVEPOINT dispatch_offer");
      await client.query("RELEASE SAVEPOINT dispatch_offer");
      return null;
    }
    const attempt = rows[0];
    return {
      attempt,
      driver: {
        id: best.driver.id,
        name: best.driver.name,
        vehicle_type: best.driver.vehicle_type,
        vehicle_brand: best.driver.vehicle_brand,
        vehicle_plate: best.driver.vehicle_plate,
        vehicle_category: best.driver.vehicle_category ?? "standard",
      },
      distance_meters: best.distanceMeters,
      eta_minutes: best.etaMinutes,
      gps_age_seconds: best.gpsAgeSeconds,
      radius_meters: radius,
      candidates_count: within.length,
      expires_at: attempt.expires_at,
      offer_timeout_seconds: OFFER_TIMEOUT_SECONDS,
    };
  }
  return null;
}

export { query };
