// GET /api/tinulung/track/[token] — data publik halaman /lacak/<token>
// (ITEM 7, 11 Des 2026). TANPA login: token di URL adalah satu-satunya
// kredensial — yang dicocokkan HANYA HASH SHA-256-nya dengan
// tinulung_trip_shares.token_hash (pola migrasi 007).
//
// - token tidak dikenal / dicabut (revoked_at) / kedaluwarsa -> 404
//   dengan pesan yang SAMA (anti-enumerasi: tidak dibedakan).
// - trip masih aktif (ASSIGNED/ARRIVED/IN_TRIP) -> live: true +
//   posisi driver terakhir + kesegaran GPS + alamat jemput/tujuan.
//   SEARCHING/SCHEDULED (belum ada driver) tetap alamat jemput/tujuan
//   supaya tautan berguna sebelum driver ditugaskan.
// - trip sudah COMPLETED/CANCELLED -> status akhir SAJA (inspeksi
//   #21): tanpa alamat, koordinat, kendaraan, maupun posisi, walau
//   token tautan masih dalam masa 24 jamnya.
// - TIDAK PERNAH dikembalikan: nomor HP siapa pun, nama lengkap driver
//   (nama depan saja), nama/HP pelanggan, chat, tarif, atau data lain
//   di luar yang perlu dilihat penerima tautan.
import crypto from "crypto";
import { ok, fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { query } from "../../../../lib/tinulung-db.js";
import { freshnessOf } from "../../drivers/[id]/location/route.js";

const ACTIVE_TRIP = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

function firstName(fullName) {
  const first = String(fullName || "").trim().split(/\s+/)[0] || "";
  return first || null;
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const { token } = await context.params;
  if (!token || typeof token !== "string" || token.length < 20) {
    return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
  }
  try {
    const { rows } = await query(
      `SELECT o.id AS order_id, o.status, o.service_type, o.variant,
              o.pickup_address, o.pickup_lat, o.pickup_lng,
              o.destination_address, o.destination_lat, o.destination_lng,
              d.name AS driver_name, d.vehicle_type, d.vehicle_brand,
              d.vehicle_plate, d.last_lat, d.last_lng,
              d.last_bearing, d.last_location_at
         FROM tinulung_trip_shares s
         JOIN tinulung_orders o ON o.id = s.order_id
    LEFT JOIN tinulung_drivers d ON d.id = o.driver_id
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND (s.expires_at IS NULL OR s.expires_at > now())
        LIMIT 1`,
      [sha256Hex(token)],
    );
    const row = rows[0];
    if (!row) {
      // Sengaja sama seperti order tidak ditemukan — jangan bocorkan
      // apakah token pernah ada, dicabut, atau kedaluwarsa.
      return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    }
    const status = String(row.status || "").toUpperCase();
    const live = ACTIVE_TRIP.includes(status);
    // Selesai/batal: kurangi jadi status saja (inspeksi #21).
    if (status === "COMPLETED" || status === "CANCELLED") {
      return ok({
        order_id: row.order_id,
        status: row.status,
        live: false,
        pickup: null,
        destination: null,
        driver: null,
        driver_location: null,
      });
    }
    const driverLocation =
      live && row.last_lat != null && row.last_lng != null
        ? {
            lat: Number(row.last_lat),
            lng: Number(row.last_lng),
            bearing: row.last_bearing != null ? Number(row.last_bearing) : null,
            last_location_at: row.last_location_at,
            ...freshnessOf(row.last_location_at),
          }
        : null;
    return ok({
      order_id: row.order_id,
      status: row.status,
      service_type: row.service_type ?? null,
      variant: row.variant ?? null,
      live,
      pickup: {
        address: row.pickup_address ?? null,
        lat: row.pickup_lat != null ? Number(row.pickup_lat) : null,
        lng: row.pickup_lng != null ? Number(row.pickup_lng) : null,
      },
      destination: {
        address: row.destination_address ?? null,
        lat: row.destination_lat != null ? Number(row.destination_lat) : null,
        lng: row.destination_lng != null ? Number(row.destination_lng) : null,
      },
      // Nama depan driver saja + kendaraan (tanpa nama lengkap, tanpa
      // nomor HP). Posisi hanya bila trip aktif; trip selesai/batal
      // mengembalikan driver: null.
      driver: live
        ? {
            first_name: firstName(row.driver_name),
            vehicle_type: row.vehicle_type ?? null,
            vehicle_brand: row.vehicle_brand ?? null,
            vehicle_plate: row.vehicle_plate ?? null,
          }
        : null,
      driver_location: driverLocation,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
