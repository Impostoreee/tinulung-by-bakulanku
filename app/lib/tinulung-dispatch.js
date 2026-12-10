// Logika dispatch Tinulung (pola Kawai0511, implementasi nyata di Postgres).
// - Kelayakan ketat: driver APPROVED, dokumen KTP+SIM+STNK+FOTO_KENDARAAN
//   semua APPROVED & belum kedaluwarsa, kendaraan aktif, is_online,
//   GPS FRESH (last_location_at < 15 detik), tidak ada order aktif.
// - Radius melebar bertahap 1500 -> 3000 -> 5000 m (Madiun Raya antar-kabupaten).
// - Ranking deterministik: ETA jemput -> jarak -> kesegaran GPS -> lama idle
//   -> driver id (tie-breaker).
// - Offer 30 detik; kandidat habis -> order TETAP SEARCHING (jangan dibatalkan).
import { query, haversineMeters } from "./tinulung-helpers.js";

export const OFFER_TIMEOUT_SECONDS = 30;
export const GPS_FRESH_SECONDS = 15;
export const DISPATCH_RADII_METERS = [1500, 3000, 5000];
const REQUIRED_DOCS = ["KTP", "SIM", "STNK", "FOTO_KENDARAAN"];
// Kecepatan asumsi untuk ETA: 30 km/jam = 500 m/menit.
const METERS_PER_MINUTE = 500;

// Tandai tawaran OFFERED yang sudah kedaluwarsa sebagai TIMEOUT.
export async function expireStaleAttempts(client, orderId) {
  await client.query(
    `UPDATE tinulung_dispatch_attempts
        SET status = 'TIMEOUT', responded_at = now()
      WHERE order_id = $1 AND status = 'OFFERED' AND expires_at < now()`,
    [orderId],
  );
}

async function findEligibleDrivers(client, orderId) {
  const { rows } = await client.query(
    `SELECT d.id, d.name, d.vehicle_type, d.vehicle_brand, d.vehicle_plate,
            d.last_lat, d.last_lng, d.last_location_at, d.last_idle_at
       FROM tinulung_drivers d
      WHERE d.status = 'APPROVED'
        AND d.is_online = true
        AND d.last_lat IS NOT NULL AND d.last_lng IS NOT NULL
        AND d.last_location_at >= now() - interval '${GPS_FRESH_SECONDS} seconds'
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
            SELECT DISTINCT ON (doc_type) doc_type, status, expires_at
              FROM tinulung_driver_documents
             WHERE driver_id = d.id
             ORDER BY doc_type, created_at DESC
          ) latest
          WHERE latest.doc_type = ANY ($2::text[])
            AND latest.status = 'APPROVED'
            AND (latest.expires_at IS NULL OR latest.expires_at > now())
        ) = $3`,
    [orderId, REQUIRED_DOCS, REQUIRED_DOCS.length],
  );
  return rows;
}

// Cari kandidat terbaik untuk satu order dan buat tawaran OFFERED.
// Mengembalikan null bila tidak ada kandidat (order tetap SEARCHING).
// `client` = koneksi transaksi (atau pool query).
export async function offerNextCandidate(client, order) {
  await expireStaleAttempts(client, order.id);
  const eligible = await findEligibleDrivers(client, order.id);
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
    const { rows } = await client.query(
      `INSERT INTO tinulung_dispatch_attempts
         (order_id, driver_id, status, offered_at, expires_at)
       VALUES ($1, $2, 'OFFERED', now(), $3)
       RETURNING *`,
      [order.id, best.driver.id, expiresAt.toISOString()],
    );
    const attempt = rows[0];
    return {
      attempt,
      driver: {
        id: best.driver.id,
        name: best.driver.name,
        vehicle_type: best.driver.vehicle_type,
        vehicle_brand: best.driver.vehicle_brand,
        vehicle_plate: best.driver.vehicle_plate,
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
