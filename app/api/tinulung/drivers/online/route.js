// GET /api/tinulung/drivers/online — sesi pelanggan wajib.
// Ikon driver online di peta pelanggan (ala Gojek, Andrea 11 Des 09:39 WIB):
// posisi driver di sekitar titik jemput, SEBELUM memesan. Yang dikirim
// HANYA koordinat KASAR (3 desimal, ±100 m — cukup untuk ikon peta,
// inspeksi #38) + jenis kendaraan — TANPA id, nama, nomor HP, plat,
// atau data lain. Tanpa sesi pelanggan: 401 (posisi persis driver
// tidak lagi bisa dipanen anonim). Maks. 20 driver, radius bawaan
// 5 km (maks. 10 km).
//
// Kesegaran 5 menit (bukan 15 detik seperti dispatch): dashboard driver
// saat ini hanya mengirim lokasi otomatis tiap 10 detik SELAMA TRIP;
// saat ONLINE tanpa trip, lokasi hanya terkirim saat tombol ONLINE /
// "Perbarui lokasi saya" ditekan. Supaya ikon tidak langsung hilang
// begitu driver selesai toggle, jendela 5 menit dipakai sementara.
// TODO: tambah heartbeat lokasi saat ONLINE tanpa trip di
// app/driver/dashboard/page.jsx (file itu sedang dikerjakan room Driver
// untuk tab Pesan — JANGAN disentuh sampai pekerjaan itu mendarat),
// lalu kecilkan lagi jendela ini ke ~60 detik.
//
// Fail-soft: bila DB belum dikonfigurasi / error, kembalikan daftar
// kosong — peta tetap jalan, hanya tanpa ikon driver.
import { ok, haversineMeters, isValidLatLng } from "../../../../lib/tinulung-helpers.js";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

const DEFAULT_RADIUS_KM = 5;
const MAX_RADIUS_KM = 10;
const MAX_DRIVERS = 20;
const FRESH_MINUTES = 5;

export async function GET(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const lat = Number(params.get("lat"));
  const lng = Number(params.get("lng"));
  if (!isValidLatLng(lat, lng)) return ok({ drivers: [] });
  const radiusKm = Math.min(
    MAX_RADIUS_KM,
    Math.max(1, Number(params.get("radius_km")) || DEFAULT_RADIUS_KM)
  );
  const radiusM = radiusKm * 1000;
  // Kotak pembatas kasar di SQL (1 derajat lat ~111 km), jarak pasti
  // disaring lagi di JS dengan haversine.
  const dLat = radiusKm / 111;
  const dLng = radiusKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  let rows = [];
  try {
    const res = await query(
      `SELECT last_lat, last_lng, vehicle_type
         FROM tinulung_drivers
        WHERE status = 'APPROVED'
          AND is_online = true
          AND last_lat IS NOT NULL AND last_lng IS NOT NULL
          AND last_location_at >= now() - interval '${FRESH_MINUTES} minutes'
          AND last_lat BETWEEN $1 AND $2
          AND last_lng BETWEEN $3 AND $4
        LIMIT 50`,
      [lat - dLat, lat + dLat, lng - dLng, lng + dLng]
    );
    rows = res.rows || [];
  } catch {
    return ok({ drivers: [] });
  }
  const drivers = rows
    .map((r) => ({
      lat: Number(r.last_lat),
      lng: Number(r.last_lng),
      vehicle_type: String(r.vehicle_type || "MOTOR").toUpperCase(),
    }))
    .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng))
    .filter((d) => haversineMeters(lat, lng, d.lat, d.lng) <= radiusM)
    .slice(0, MAX_DRIVERS)
    // Presisi dikurangi ke 3 desimal (±100 m) — ikon peta tetap
    // masuk akal, posisi persis driver tidak bocor (inspeksi #38).
    .map((d) => ({
      lat: Math.round(d.lat * 1000) / 1000,
      lng: Math.round(d.lng * 1000) / 1000,
      vehicle_type: d.vehicle_type,
    }));
  return ok({ drivers });
}
