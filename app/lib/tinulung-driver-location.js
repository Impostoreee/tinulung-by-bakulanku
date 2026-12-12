// Query + respons update lokasi driver (toggle ONLINE/OFFLINE +
// heartbeat GPS). Dipisah dari route supaya bisa diuji node tanpa DB.
//
// BUG 12 Des 2026 (screenshot Andrea 12:29 WIB): handler POST route
// lokasi mengembalikan `auto_offline: swept.length > 0`, padahal
// `swept` hanya didefinisikan di handler GET (sweep auto-offline).
// ReferenceError sesudah UPDATE berhasil -> ditangkap catch ->
// 500 "Kesalahan server." untuk SEMUA POST lokasi: toggle ONLINE
// selalu gagal di UI (walau is_online sempat tertulis di DB) dan
// heartbeat lokasi selalu error. Perbaikan: respons POST dibangun
// di sini dengan auto_offline=false yang jujur — lokasi baru saja
// diperbarui segar, sweep auto-offline tetap tugas GET.
import { gpsFreshness } from "./tinulung-driver-presence.js";

// id tinulung_drivers uuid; last_bearing numeric (cast eksplisit
// supaya parameter null tidak membingungkan inferensi tipe).
export const DRIVER_LOCATION_UPDATE_SQL = `UPDATE tinulung_drivers
          SET last_lat = $1, last_lng = $2, last_location_at = now(),
              last_bearing = CASE WHEN $3::numeric IS NULL THEN last_bearing ELSE $3::numeric END,
              is_online = ($4 AND status = 'APPROVED'),
              last_idle_at = CASE
                WHEN $4 = true AND status = 'APPROVED' AND (is_online = false OR last_idle_at IS NULL)
                     AND NOT EXISTS (
                       SELECT 1 FROM tinulung_orders o
                        WHERE o.driver_id = tinulung_drivers.id
                          AND o.status IN ('ASSIGNED','ARRIVED','IN_TRIP'))
                THEN now() ELSE last_idle_at END,
              updated_at = now()
        WHERE id = $5::uuid
        RETURNING *`;

export function driverLocationResponse(d, { autoOffline = false } = {}) {
  return {
    driver_id: d.id,
    is_online: d.is_online,
    // Status pendaftaran + sebab ONLINE ditahan server (PENDING/
    // REJECTED/SUSPENDED tidak bisa online — dispatch memang hanya
    // APPROVED, UI tidak boleh mengaku ONLINE; audit 12 Des 2026).
    driver_status: d.status ?? null,
    online_blocked: d.status != null && d.status !== "APPROVED",
    auto_offline: autoOffline === true,
    last_lat: d.last_lat,
    last_lng: d.last_lng,
    last_bearing: d.last_bearing != null ? Number(d.last_bearing) : null,
    last_location_at: d.last_location_at,
    ...gpsFreshness(d.last_location_at),
  };
}
