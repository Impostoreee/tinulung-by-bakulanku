// GET/POST /api/tinulung/admin/tariff — admin only (sesi ADMIN, cookie).
// GET: seluruh konfigurasi tarif (termasuk non-aktif) dengan rincian base/per_km.
// POST: ubah/tambah satu service_key (base_fare, per_km_rate, minimum_fare,
// is_active). surge_multiplier SELALU dipaksa 1.00 dan
// platform_commission_percent SELALU 5 — tidak bisa diubah lewat endpoint ini.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { FALLBACK_TARIFFS } from "../../../../lib/tinulung-fare.js";

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT service_key, base_fare, per_km_rate, per_minute_rate,
              minimum_fare, platform_commission_percent, surge_multiplier,
              is_active, updated_at
         FROM tinulung_tariff_configurations ORDER BY service_key`,
    );
    return ok({ tariffs: rows });
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function POST(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const serviceKey = String(body.service_key ?? "").trim();
  if (!FALLBACK_TARIFFS[serviceKey]) {
    return fail(
      `service_key tidak dikenal. Pilihan: ${Object.keys(FALLBACK_TARIFFS).join(", ")}.`,
      400,
      "INVALID_SERVICE",
    );
  }
  const baseFare = Number(body.base_fare);
  const perKmRate = Number(body.per_km_rate);
  const minimumFare = body.minimum_fare != null ? Number(body.minimum_fare) : baseFare;
  if (![baseFare, perKmRate, minimumFare].every((n) => Number.isFinite(n) && n >= 0)) {
    return fail("base_fare, per_km_rate, dan minimum_fare harus angka >= 0.", 400, "INVALID_TARIFF");
  }
  const isActive = body.is_active !== false;
  try {
    const { rows } = await query(
      `INSERT INTO tinulung_tariff_configurations
         (service_key, base_fare, per_km_rate, per_minute_rate, minimum_fare,
          platform_commission_percent, surge_multiplier, is_active, updated_at)
       VALUES ($1, $2, $3, 0, $4, 5, 1.00, $5, now())
       ON CONFLICT (service_key) DO UPDATE SET
         base_fare = EXCLUDED.base_fare,
         per_km_rate = EXCLUDED.per_km_rate,
         minimum_fare = EXCLUDED.minimum_fare,
         platform_commission_percent = 5,
         surge_multiplier = 1.00,
         is_active = EXCLUDED.is_active,
         updated_at = now()
       RETURNING *`,
      [serviceKey, Math.round(baseFare), Math.round(perKmRate), Math.round(minimumFare), isActive],
    );
    return ok({ tariff: rows[0] });
  } catch (err) {
    return dbErrorResponse(err);
  }
}
