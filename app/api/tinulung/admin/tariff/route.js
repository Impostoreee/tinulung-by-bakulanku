// GET/POST /api/tinulung/admin/tariff — admin only (sesi ADMIN, cookie).
// GET: seluruh konfigurasi tarif (termasuk non-aktif) dengan rincian
// base/per_km/tier. Layanan yang belum punya baris DB dilengkapi nilai
// fallback yang sedang berlaku (source: "fallback") supaya form admin
// selalu menampilkan tarif efektif apa adanya — bukan kosong/konstanta
// klien.
// POST: ubah/tambah satu service_key. Field yang TIDAK dikirim
// mempertahankan nilai DB yang ada (atau fallback bila belum ada baris)
// — menyimpan tanpa mengubah TIDAK mereset tier/komisi/per-menit/status
// aktif diam-diam (temuan audit 7: dulu per_km_rate_after_tier yang
// tidak dikirim form diisi ulang = per_km_rate, 2.100 -> 2.250).
// surge_multiplier SELALU dipaksa 1.00 (kebijakan, ditampilkan di form).
// Butuh migrasi 008 (kolom tier) sudah jalan.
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
import { FALLBACK_TARIFFS, mergeTariffUpdate } from "../../../../lib/tinulung-fare.js";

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
    const tariffs = rows.map((r) => ({ ...r, source: "db" }));
    for (const [key, fb] of Object.entries(FALLBACK_TARIFFS)) {
      if (!tariffs.some((r) => r.service_key === key)) {
        tariffs.push({
          service_key: key,
          base_fare: fb.base_fare,
          per_km_rate: fb.per_km_rate,
          per_minute_rate: fb.per_minute_rate ?? 0,
          tier_threshold_km: fb.tier_threshold_km ?? 10,
          per_km_rate_after_tier: fb.per_km_rate_after_tier ?? fb.per_km_rate,
          minimum_fare: fb.minimum_fare ?? fb.base_fare,
          platform_commission_percent: fb.platform_commission_percent ?? 5,
          surge_multiplier: 1.0,
          is_active: fb.is_active !== false,
          source: "fallback",
        });
      }
    }
    return ok({ tariffs });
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
  // Nilai yang berlaku sekarang: baris DB bila ada, selain itu
  // fallback. Field yang tidak dikirim memakai nilai ini apa adanya.
  let existing = null;
  try {
    const { rows } = await query(
      `SELECT service_key, base_fare, per_km_rate, per_minute_rate,
              tier_threshold_km, per_km_rate_after_tier,
              minimum_fare, platform_commission_percent, is_active
         FROM tinulung_tariff_configurations
        WHERE service_key = $1 LIMIT 1`,
      [serviceKey],
    );
    existing = rows[0] ?? null;
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
  const fb = FALLBACK_TARIFFS[serviceKey];
  const merged = mergeTariffUpdate(body, existing, fb);
  const {
    base_fare: baseFare,
    per_km_rate: perKmRate,
    minimum_fare: minimumFare,
    tier_threshold_km: tierThresholdKm,
    per_km_rate_after_tier: perKmAfterTier,
    per_minute_rate: perMinuteRate,
    platform_commission_percent: commissionPct,
    is_active: isActive,
  } = merged;
  if (![baseFare, perKmRate, minimumFare, tierThresholdKm, perKmAfterTier, perMinuteRate]
      .every((n) => Number.isFinite(n) && n >= 0)
      || !Number.isFinite(commissionPct) || commissionPct < 0 || commissionPct > 100) {
    return fail(serverErr(lang, "srv.admin.tariff_invalid"), 400, "INVALID_TARIFF");
  }
  try {
    const { rows } = await query(
      `INSERT INTO tinulung_tariff_configurations
         (service_key, base_fare, per_km_rate, per_minute_rate, minimum_fare,
          tier_threshold_km, per_km_rate_after_tier,
          platform_commission_percent, surge_multiplier, is_active, updated_at)
       VALUES ($1, $2, $3, $9, $4, $5, $6, $8, 1.00, $7, now())
       ON CONFLICT (service_key) DO UPDATE SET
         base_fare = EXCLUDED.base_fare,
         per_km_rate = EXCLUDED.per_km_rate,
         per_minute_rate = EXCLUDED.per_minute_rate,
         minimum_fare = EXCLUDED.minimum_fare,
         tier_threshold_km = EXCLUDED.tier_threshold_km,
         per_km_rate_after_tier = EXCLUDED.per_km_rate_after_tier,
         platform_commission_percent = EXCLUDED.platform_commission_percent,
         surge_multiplier = 1.00,
         is_active = EXCLUDED.is_active,
         updated_at = now()
       RETURNING *`,
      [serviceKey, Math.round(baseFare), Math.round(perKmRate), Math.round(minimumFare),
       tierThresholdKm, Math.round(perKmAfterTier), isActive, commissionPct,
       Math.round(perMinuteRate)],
    );
    return ok({ tariff: rows[0] });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
