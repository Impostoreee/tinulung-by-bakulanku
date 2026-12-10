// POST /api/tinulung/drivers/[id]/location — update lokasi GPS driver.
// GET  /api/tinulung/drivers/[id]/location — kesegaran lokasi.
// Hanya driver itu sendiri atau admin. Kesegaran GPS:
// FRESH < 15 detik, STALE < 5 menit, EXPIRED >= 5 menit.
// last_idle_at diset saat driver mulai online tanpa order aktif
// (dipakai ranking dispatch: idle lebih lama menang).
import {
  ok,
  fail,
  readJson,
  isValidLatLng,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getDriver, isAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { GPS_FRESH_SECONDS } from "../../../../../lib/tinulung-dispatch.js";

const STALE_SECONDS = 300; // 5 menit

export function freshnessOf(lastLocationAt) {
  if (!lastLocationAt) return { freshness: "EXPIRED", gps_age_seconds: null };
  const age = Math.max(0, Math.round((Date.now() - new Date(lastLocationAt).getTime()) / 1000));
  if (age < GPS_FRESH_SECONDS) return { freshness: "FRESH", gps_age_seconds: age };
  if (age < STALE_SECONDS) return { freshness: "STALE", gps_age_seconds: age };
  return { freshness: "EXPIRED", gps_age_seconds: age };
}

function authorize(request, id) {
  const driver = getDriver(request);
  return isAdmin(request) || (driver && driver.id === id);
}

export async function POST(request, context) {
  const { id } = await context.params;
  if (!authorize(request, id)) {
    return fail("Hanya driver itu sendiri atau admin yang boleh memperbarui lokasi.", 403, "FORBIDDEN");
  }
  const body = await readJson(request);
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!isValidLatLng(lat, lng)) {
    return fail("lat/lng wajib angka koordinat valid.", 400, "INVALID_LOCATION");
  }
  const isOnline = body.is_online === true;
  try {
    const { rows } = await query(
      `UPDATE tinulung_drivers
          SET last_lat = $1, last_lng = $2, last_location_at = now(),
              is_online = $3,
              last_idle_at = CASE
                WHEN $3 = true AND (is_online = false OR last_idle_at IS NULL)
                     AND NOT EXISTS (
                       SELECT 1 FROM tinulung_orders o
                        WHERE o.driver_id = tinulung_drivers.id
                          AND o.status IN ('ASSIGNED','ARRIVED','IN_TRIP'))
                THEN now() ELSE last_idle_at END,
              updated_at = now()
        WHERE id = $4
        RETURNING *`,
      [lat, lng, isOnline, id],
    );
    if (!rows.length) return fail("Driver tidak ditemukan.", 404, "NOT_FOUND");
    const d = rows[0];
    return ok({
      driver_id: d.id,
      is_online: d.is_online,
      last_lat: d.last_lat,
      last_lng: d.last_lng,
      last_location_at: d.last_location_at,
      ...freshnessOf(d.last_location_at),
    });
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function GET(request, context) {
  const { id } = await context.params;
  if (!authorize(request, id)) {
    return fail("Hanya driver itu sendiri atau admin yang boleh melihat lokasi.", 403, "FORBIDDEN");
  }
  try {
    const { rows } = await query(
      "SELECT id, is_online, last_lat, last_lng, last_location_at FROM tinulung_drivers WHERE id = $1 LIMIT 1",
      [id],
    );
    if (!rows.length) return fail("Driver tidak ditemukan.", 404, "NOT_FOUND");
    const d = rows[0];
    return ok({
      driver_id: d.id,
      is_online: d.is_online,
      last_lat: d.last_lat,
      last_lng: d.last_lng,
      last_location_at: d.last_location_at,
      ...freshnessOf(d.last_location_at),
    });
  } catch (err) {
    return dbErrorResponse(err);
  }
}
