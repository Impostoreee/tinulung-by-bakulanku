// GET/POST /api/tinulung/admin/tariff — admin only (sesi ADMIN, cookie).
// GET: seluruh konfigurasi tarif (termasuk non-aktif) dengan rincian base/per_km.
// POST: ubah/tambah satu service_key (base_fare, per_km_rate, minimum_fare,
// tier_threshold_km, per_km_rate_after_tier, is_active). surge_multiplier
// SELALU dipaksa 1.00 dan platform_commission_percent mengikuti tarif
// fallback layanan itu (5% biasa, 10% T-Delivere besar) — tidak bisa
// diubah lewat endpoint ini. Butuh migrasi 008 (kolom tier) sudah jalan.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { FALLBACK_TARIFFS } from "../../../../lib/tinulung-fare.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT service_key, base_fare, per_km_rate, per_minute_rate,
              tier_threshold_km, per_km_rate_after_tier,
              minimum_fare, platform_commission_percent, surge_multiplier,
              is_active, updated_at
         FROM tinulung_tariff_configurations ORDER BY service_key`,
    );
    return ok({ tariffs: rows });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const serviceKey = String(body.service_key ?? "").trim();
  if (!FALLBACK_TARIFFS[serviceKey]) {
    return fail(
      serverErr(lang, "srv.admin.tariff_service_invalid", { choices: Object.keys(FALLBACK_TARIFFS).join(", ") }),
      400,
      "INVALID_SERVICE",
    );
  }
  const baseFare = Number(body.base_fare);
  const perKmRate = Number(body.per_km_rate);
  const minimumFare = body.minimum_fare != null ? Number(body.minimum_fare) : baseFare;
  const tierThresholdKm = body.tier_threshold_km != null ? Number(body.tier_threshold_km) : 10;
  const perKmAfterTier = body.per_km_rate_after_tier != null
    ? Number(body.per_km_rate_after_tier)
    : perKmRate;
  if (![baseFare, perKmRate, minimumFare, tierThresholdKm, perKmAfterTier]
      .every((n) => Number.isFinite(n) && n >= 0)) {
    return fail(serverErr(lang, "srv.admin.tariff_invalid"), 400, "INVALID_TARIFF");
  }
  const isActive = body.is_active !== false;
  // Komisi mengikuti layanan (5% biasa, 10% T-Delivere besar) — bila
  // admin menyimpan tarif layanan besar, komisinya tetap 10%, bukan 5%.
  const commissionPct = Number(FALLBACK_TARIFFS[serviceKey].platform_commission_percent ?? 5);
  try {
    const { rows } = await query(
      `INSERT INTO tinulung_tariff_configurations
         (service_key, base_fare, per_km_rate, per_minute_rate, minimum_fare,
          tier_threshold_km, per_km_rate_after_tier,
          platform_commission_percent, surge_multiplier, is_active, updated_at)
       VALUES ($1, $2, $3, 0, $4, $5, $6, $8, 1.00, $7, now())
       ON CONFLICT (service_key) DO UPDATE SET
         base_fare = EXCLUDED.base_fare,
         per_km_rate = EXCLUDED.per_km_rate,
         minimum_fare = EXCLUDED.minimum_fare,
         tier_threshold_km = EXCLUDED.tier_threshold_km,
         per_km_rate_after_tier = EXCLUDED.per_km_rate_after_tier,
         platform_commission_percent = EXCLUDED.platform_commission_percent,
         surge_multiplier = 1.00,
         is_active = EXCLUDED.is_active,
         updated_at = now()
       RETURNING *`,
      [serviceKey, Math.round(baseFare), Math.round(perKmRate), Math.round(minimumFare),
       tierThresholdKm, Math.round(perKmAfterTier), isActive, commissionPct],
    );
    return ok({ tariff: rows[0] });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
