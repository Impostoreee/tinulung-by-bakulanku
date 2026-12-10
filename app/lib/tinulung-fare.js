// Tarif Tinulung — BERTINGKAT (DIPUTUSKAN 10 Des 2026, menggantikan
// Nujek x80% lurus per km karena terlalu mahal untuk trip antarkota).
// total = max(base + round(min(jarak, ambang) * per_km)
//             + round(max(jarak - ambang, 0) * per_km_setelah_ambang), minimum)
// Ambang default 10 km. Mobil XL = 1,2x total Mobil Hemat;
// Delivery Motor = 70% total T-Bike; Delivery Mobil = 75% total Mobil
// Hemat (sudah dihitung ke per_km_setelah_ambang masing-masing).
// Tarif utama dibaca dari tabel tinulung_tariff_configurations supaya admin
// bisa ubah tanpa deploy; bila DB/tabel belum ada, fallback ke konstanta
// di bawah (angka yang sama persis dengan app/lib/fares.js).
// Surge JANGAN diaktifkan: surge_multiplier selalu 1.00.
// Bagi hasil: 95% driver / 5% Bakulanku (platform_commission_percent = 5).
// JANGAN tampilkan base_fare / per_km_rate ke pelanggan — hanya total.
// T-Food ("Segera") belum punya tarif: calculateFare mengembalikan null.
import { query } from "./tinulung-db.js";

export const SURGE_MULTIPLIER = 1.0;
export const COMMISSION_PERCENT = 5;
export const DRIVER_SHARE_PERCENT = 95;

// service_key = id layanan di app/lib/fares.js. service_type/variant = nama
// yang tampil ke pelanggan (T-Bike / T-Car / T-Delivere).
export const FALLBACK_TARIFFS = {
  motor: {
    service_key: "motor",
    service_type: "T-Bike",
    variant: "Ojek Motor",
    service_label: "T-Bike — Ojek Motor",
    base_fare: 6160,
    per_km_rate: 2640,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 1900,
    per_minute_rate: 0,
    minimum_fare: 6160,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  hemat: {
    service_key: "hemat",
    service_type: "T-Car",
    variant: "Mobil Hemat",
    service_label: "T-Car — Mobil Hemat",
    base_fare: 11440,
    per_km_rate: 6160,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 3200,
    per_minute_rate: 0,
    minimum_fare: 11440,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  xl: {
    service_key: "xl",
    service_type: "T-Car",
    variant: "Mobil XL",
    service_label: "T-Car — Mobil XL",
    base_fare: 13728,
    per_km_rate: 7392,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 3840,
    per_minute_rate: 0,
    minimum_fare: 13728,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dmotor: {
    service_key: "dmotor",
    service_type: "T-Delivere",
    variant: "Delivery Motor",
    service_label: "T-Delivere — Delivery Motor",
    base_fare: 4312,
    per_km_rate: 1848,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 1330,
    per_minute_rate: 0,
    minimum_fare: 4312,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dmobil: {
    service_key: "dmobil",
    service_type: "T-Delivere",
    variant: "Delivery Mobil",
    service_label: "T-Delivere — Delivery Mobil",
    base_fare: 8580,
    per_km_rate: 4620,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 2400,
    per_minute_rate: 0,
    minimum_fare: 8580,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
};

// Terima service_type/variant dari klien ATAU service_key langsung.
export function resolveServiceKey(service_type, variant) {
  const st = String(service_type ?? "").trim();
  const v = String(variant ?? "").trim();
  if (FALLBACK_TARIFFS[st]) return st; // klien mengirim service_key langsung
  const byVariant = {
    "Ojek Motor": "motor",
    Motor: "motor",
    "Mobil Hemat": "hemat",
    Hemat: "hemat",
    "Mobil XL": "xl",
    XL: "xl",
    "Delivery Motor": "dmotor",
    "Delivery Mobil": "dmobil",
  };
  if (byVariant[v]) return byVariant[v];
  if (st === "T-Bike") return "motor";
  if (st === "T-Car") return v.toLowerCase().includes("xl") ? "xl" : "hemat";
  if (st === "T-Delivere") return v.toLowerCase().includes("mobil") ? "dmobil" : "dmotor";
  return null; // T-Food / tidak dikenal -> tanpa tarif
}

export async function getTariff(serviceKey) {
  try {
    const { rows } = await query(
      `SELECT service_key, base_fare, per_km_rate, per_minute_rate,
              tier_threshold_km, per_km_rate_after_tier,
              minimum_fare, platform_commission_percent, surge_multiplier, is_active
         FROM tinulung_tariff_configurations
        WHERE service_key = $1 AND is_active = true
        LIMIT 1`,
      [serviceKey],
    );
    if (rows.length > 0) {
      const t = rows[0];
      return {
        ...t,
        base_fare: Number(t.base_fare),
        per_km_rate: Number(t.per_km_rate),
        tier_threshold_km: Number(t.tier_threshold_km ?? 10),
        per_km_rate_after_tier: Number(t.per_km_rate_after_tier ?? t.per_km_rate),
        per_minute_rate: Number(t.per_minute_rate ?? 0),
        minimum_fare: Number(t.minimum_fare ?? t.base_fare),
        platform_commission_percent: Number(t.platform_commission_percent ?? 5),
        surge_multiplier: 1.0, // surge tidak pernah dipakai
      };
    }
  } catch {
    // DB/tabel/kolom baru belum ada -> fallback konstanta (bukan error).
  }
  return FALLBACK_TARIFFS[serviceKey] ?? null;
}

export async function listTariffs() {
  try {
    const { rows } = await query(
      `SELECT service_key, base_fare, per_km_rate, per_minute_rate,
              tier_threshold_km, per_km_rate_after_tier,
              minimum_fare, platform_commission_percent, surge_multiplier, is_active
         FROM tinulung_tariff_configurations
        ORDER BY service_key`,
    );
    if (rows.length > 0) return rows;
  } catch {
    // fallback di bawah
  }
  return Object.values(FALLBACK_TARIFFS);
}

// Total bertingkat (tanpa minimum): base + per_km * min(jarak, ambang)
// + per_km_setelah_ambang * max(jarak - ambang, 0). Dipakai server dan
// tampilan publik supaya angkanya selalu sama.
export function tieredTotal(tariff, distanceKm) {
  const km = Math.max(0, Number(distanceKm) || 0);
  const base = Number(tariff.base_fare);
  const perKm = Number(tariff.per_km_rate);
  const threshold = Number(tariff.tier_threshold_km ?? 10);
  const perKmAfter = Number(tariff.per_km_rate_after_tier ?? perKm);
  const firstLeg = Math.min(km, threshold);
  const restLeg = Math.max(0, km - threshold);
  return base + Math.round(firstLeg * perKm) + Math.round(restLeg * perKmAfter);
}

// Hitung tarif. Mengembalikan null bila layanan belum punya tarif (T-Food).
export async function calculateFare(serviceKey, distanceKm) {
  const tariff = await getTariff(serviceKey);
  if (!tariff) return null;
  const km = Math.max(0, Number(distanceKm) || 0);
  const total = Math.max(tieredTotal(tariff, km), tariff.minimum_fare);
  const snapshot = {
    service_key: serviceKey,
    variant: tariff.variant ?? FALLBACK_TARIFFS[serviceKey]?.variant ?? null,
    base_fare: tariff.base_fare,
    per_km_rate: tariff.per_km_rate,
    tier_threshold_km: tariff.tier_threshold_km ?? 10,
    per_km_rate_after_tier: tariff.per_km_rate_after_tier ?? tariff.per_km_rate,
    distance_km: km,
    total,
    currency: "IDR",
  };
  return { total, snapshot, tariff };
}

// Tampilan publik: hanya label + total contoh (jarak 5 km). Tanpa base/per_km.
export function publicTariffView(row, exampleKm = 5) {
  const minimum = Number(row.minimum_fare ?? row.base_fare);
  const exampleTotal = Math.max(tieredTotal(row, exampleKm), minimum);
  const label =
    row.service_label ??
    FALLBACK_TARIFFS[row.service_key]?.service_label ??
    row.service_key;
  return {
    service_key: row.service_key,
    service_label: label,
    example_distance_km: exampleKm,
    example_total_fare: exampleTotal,
    currency: "IDR",
  };
}
