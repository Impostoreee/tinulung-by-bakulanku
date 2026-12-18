// Tarif Tinulung — BERTINGKAT di bawah Gojek (DIPUTUSKAN 10 Des 2026,
// menggantikan tarif bertingkat 008 yang masih lebih mahal dari Gojek
// di 5 dan 10 km). Patokan Gojek Madiun Zona I: GoRide ~Rp5.000+Rp2.300/km,
// GoCar ~Rp12.000+Rp4.000/km (cocok dengan harga terukur 33,9 km:
// GoRide Rp83.000, GoCar Rp148.000). Tarif baru di bawah Gojek di semua
// jarak 5/10/33,9/109,7/147,6 km.
// total = max(base + round(min(jarak, ambang) * per_km)
//             + round(max(jarak - ambang, 0) * per_km_setelah_ambang), minimum)
// Ambang default 10 km. Mobil XL = 1,2x total Mobil Hemat;
// Delivery Motor = 60% total T-Bike (diubah 70% -> 60% pada 10 Des 2026
// supaya di bawah GoSend Madiun: Rp2.000/km, minimum Rp10.000);
// Delivery Mobil = 75% total Mobil Hemat (sudah dihitung ke
// per_km_setelah_ambang masing-masing).
// LAYANAN BARU — prioritas tinggi Gojek (DIPUTUSKAN 10 Des 2026):
//   T-Bike Comfort = 1,05x total T-Bike (motor besar). Nilai 1,05x
//   dibulatkan ke rupiah terdekat karena kolom tarif integer: dasar
//   5.250, 2.363/km, 2.205/km setelah 10 km (total selisih maks Rp5
//   dari 1,05x persis). Dispatch hanya ke driver MOTOR dengan
//   vehicle_category = 'comfort' (lihat tinulung-dispatch.js).
//   T-Delivere Hemat (Same Day) = 70% total Delivery Motor: dasar 2.100,
//   945/km, 882/km setelah 10 km. Batas WAJIB ditegakkan saat order
//   dibuat (app/api/tinulung/orders/route.js): maks 5 kg, maks 15 km.
//   T-Mart (belanja harian): ongkir = tarif Delivery Motor persis.
//   T-Shop (personal shopper): ongkir = tarif Delivery Motor + biaya
//   belanja Rp5.000 (dilebur ke dasar: 8.000). Harga barang dibayar
//   pelanggan ke driver saat barang diterima (tunai, v1).
// T-Food (ongkir antar makanan, DIPUTUSKAN 10 Des 2026 di bawah GoFood
// Madiun Zona I: ~Rp2.300/km + layanan Rp2.500 + jasa aplikasi ~Rp3.000):
// dasar Rp3.000 + Rp1.800/km, lalu Rp1.600/km setelah 10 km. T-Food
// LIVE sejak ITEM 3 (11 Des 2026, migrasi 031): is_active = true di
// FALLBACK_TARIFFS dan di DB. KOMISI MERCHANT = 0 — BELUM DIPUTUSKAN
// Andrea (merchant dibayar penuh harga menu).
// Tarif utama dibaca dari tabel tinulung_tariff_configurations supaya admin
// bisa ubah tanpa deploy; bila DB/tabel belum ada, fallback ke konstanta
// di bawah (angka yang sama persis dengan migrasi tarif).
// Surge JANGAN diaktifkan: surge_multiplier selalu 1.00.
// Bagi hasil: layanan biasa 95% driver / 5% Bakulanku; T-Delivere
// besar (Pickup/Box/Van/Engkel/CDD/Fuso) 90% driver / 10% Bakulanku
// (Andrea 11 Des 2026 04:48 WIB) — platform_commission_percent per
// layanan di bawah; getCommissionPercent() membacanya.
// ATURAN BARU (Andrea 11 Des 2026 11:33 WIB): bagi hasil dihitung dari
// TARIF PENUH sebelum diskon voucher (bukan dari total bayar setelah
// diskon). Tinulung menanggung 100% potongan voucher (sementara).
// Biaya jasa aplikasi Rp2.000 tetap 100% milik Tinulung dan tidak
// masuk hitungan driver. splitDriverShare() dipakai settleOrderPayment
// dan refund pembatalan supaya rumusnya selalu sama di kedua tempat.
// JANGAN tampilkan base_fare / per_km_rate ke pelanggan — hanya total.
// (Komentar T-Food "Segera" dihapus — layanan sudah live.)
import { query } from "./tinulung-db.js";
import { APP_FEE } from "./services-public.js";

// Re-export supaya kode server cukup mengimpor dari modul tarif ini.
export { APP_FEE };

export const SURGE_MULTIPLIER = 1.0;
// Komisi default layanan biasa (5%). Layanan besar punya komisi sendiri
// di FALLBACK_TARIFFS — pakai getCommissionPercent(serviceKey).
export const COMMISSION_PERCENT = 5;
export const DRIVER_SHARE_PERCENT = 95;

// Komisi platform (%) untuk satu layanan, dari tarifnya (DB bila ada
// barisnya, fallback bila tidak). Dipakai pembagian hasil di
// settleOrderPayment — jangan hardcode 0.95 lagi.
export async function getCommissionPercent(serviceKey, client = null) {
  const t = await getTariff(serviceKey, client);
  const pct = Number(t?.platform_commission_percent ?? COMMISSION_PERCENT);
  return Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : COMMISSION_PERCENT;
}

// Bagi hasil driver dari SATU order (dipakai settleOrderPayment saat
// COMPLETED dan chargeOrderAtBooking saat pesan — rumus yang sama persis,
// supaya refund membalik angka yang sama dengan bayar).
//   fullFare  = tarif perjalanan PENUH sebelum diskon voucher
//               (order.fare_snapshot.total / promo.total_before_discount)
//   totalFare = yang dibayar pelanggan (order.total_fare, sudah termasuk
//               biaya jasa aplikasi)
//   driverShare   = (100 - komisi)% x tarif penuh, Math.round (konvensi
//                   pembulatan yang sudah dipakai rumus lama)
//   platformShare = totalFare - driverShare, BISA NEGATIF bila diskon
//                   voucher lebih besar dari bagian Tinulung — itu
//                   subsidi yang disetujui Andrea (11 Des 2026 11:31
//                   WIB), jangan "diperbaiki" dengan mengubah angka lain.
export function splitDriverShare({ fullFare, totalFare, commissionPct }) {
  const full = Math.max(0, Number(fullFare) || 0);
  const total = Math.max(0, Number(totalFare) || 0);
  const pct = Number.isFinite(Number(commissionPct)) ? Number(commissionPct) : COMMISSION_PERCENT;
  const driverShare = Math.round(full * (1 - pct / 100));
  const platformShare = total - driverShare;
  return { driverShare, platformShare, fullFare: full };
}

// Tarif penuh sebuah order (dasar bagi hasil) dari snapshot-nya.
// Urutan: snapshot.total (tarif sebelum diskon) -> promo.
// total_before_discount -> fallback total_fare - APP_FEE (baris lama
// tanpa snapshot; nilainya sama dengan tarif setelah diskon, yaitu
// rumus lama — hanya jaring pengaman, bukan jalur normal).
export function orderFullFare(order) {
  let snap = order?.fare_snapshot ?? null;
  if (typeof snap === "string") {
    try {
      snap = JSON.parse(snap);
    } catch {
      snap = null;
    }
  }
  const fromSnap = Number(snap?.total ?? snap?.promo?.total_before_discount);
  if (Number.isFinite(fromSnap) && fromSnap > 0) return fromSnap;
  const total = Number(order?.total_fare) || 0;
  return Math.max(0, total - Math.min(APP_FEE, total));
}

// service_key = id layanan katalog publik. service_type/variant = nama
// yang tampil ke pelanggan (T-Bike / T-Car / T-Delivere).
export const FALLBACK_TARIFFS = {
  motor: {
    service_key: "motor",
    service_type: "T-Bike",
    variant: "Ojek Motor",
    service_label: "T-Bike — Ojek Motor",
    base_fare: 5000,
    per_km_rate: 2250,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 2100,
    per_minute_rate: 0,
    minimum_fare: 5000,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  hemat: {
    service_key: "hemat",
    service_type: "T-Car",
    variant: "Mobil Hemat",
    service_label: "T-Car — Mobil Hemat",
    base_fare: 11000,
    per_km_rate: 3900,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 3600,
    per_minute_rate: 0,
    minimum_fare: 11000,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  // T-Bike Comfort = 1,05x total T-Bike, dibulatkan ke rupiah terdekat
  // (kolom tarif integer): 5.250 + 2.363/km, lalu 2.205/km setelah 10 km.
  // Total selisih maks Rp5 dari 1,05x persis (5 km Rp17.065 vs Rp17.063).
  bike_comfort: {
    service_key: "bike_comfort",
    service_type: "T-Bike",
    variant: "Motor Comfort",
    service_label: "T-Bike — Motor Comfort",
    base_fare: 5250,
    per_km_rate: 2363,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 2205,
    per_minute_rate: 0,
    minimum_fare: 5250,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  xl: {
    service_key: "xl",
    service_type: "T-Car",
    variant: "Mobil XL",
    service_label: "T-Car — Mobil XL",
    base_fare: 13200,
    per_km_rate: 4680,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 4320,
    per_minute_rate: 0,
    minimum_fare: 13200,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dmotor: {
    service_key: "dmotor",
    service_type: "T-Delivere",
    variant: "Delivery Motor",
    service_label: "T-Delivere — Delivery Motor",
    base_fare: 3000,
    per_km_rate: 1350,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 1260,
    per_minute_rate: 0,
    minimum_fare: 3000,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dmobil: {
    service_key: "dmobil",
    service_type: "T-Delivere",
    variant: "Delivery Mobil",
    service_label: "T-Delivere — Delivery Mobil",
    base_fare: 8250,
    per_km_rate: 2925,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 2700,
    per_minute_rate: 0,
    minimum_fare: 8250,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  // T-Delivere Hemat (Same Day) = 70% total Delivery Motor: dasar 2.100,
  // 945/km, 882/km setelah 10 km. Batas maks 5 kg / maks 15 km ditegakkan
  // di API order, bukan di modul tarif ini.
  dhemat: {
    service_key: "dhemat",
    service_type: "T-Delivere",
    variant: "Delivery Hemat",
    service_label: "T-Delivere — Delivery Hemat (Same Day)",
    base_fare: 2100,
    per_km_rate: 945,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 882,
    per_minute_rate: 0,
    minimum_fare: 2100,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  // T-Delivere Pickup/Box/Van/Engkel/CDD/Fuso (Andrea 11 Des 2026
  // 04:44 WIB; tarif ~20% di bawah Deliveree).
  dpickup: {
    service_key: "dpickup",
    service_type: "T-Delivere",
    variant: "Pickup",
    service_label: "T-Delivere — Pickup",
    base_fare: 50000,
    per_km_rate: 5500,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 5000,
    per_minute_rate: 0,
    minimum_fare: 50000,
    platform_commission_percent: 10,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dbox: {
    service_key: "dbox",
    service_type: "T-Delivere",
    variant: "Small Box",
    service_label: "T-Delivere — Small Box",
    base_fare: 50000,
    per_km_rate: 6100,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 5500,
    per_minute_rate: 0,
    minimum_fare: 50000,
    platform_commission_percent: 10,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dvan: {
    service_key: "dvan",
    service_type: "T-Delivere",
    variant: "Van",
    service_label: "T-Delivere — Van",
    base_fare: 40000,
    per_km_rate: 5500,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 5000,
    per_minute_rate: 0,
    minimum_fare: 40000,
    platform_commission_percent: 10,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dcde: {
    service_key: "dcde",
    service_type: "T-Delivere",
    variant: "Engkel (CDE)",
    service_label: "T-Delivere — Engkel (CDE)",
    base_fare: 185000,
    per_km_rate: 6100,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 5500,
    per_minute_rate: 0,
    minimum_fare: 185000,
    platform_commission_percent: 10,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dcdd: {
    service_key: "dcdd",
    service_type: "T-Delivere",
    variant: "CDD",
    service_label: "T-Delivere — CDD",
    base_fare: 390000,
    per_km_rate: 6300,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 5700,
    per_minute_rate: 0,
    minimum_fare: 390000,
    platform_commission_percent: 10,
    surge_multiplier: 1.0,
    is_active: true,
  },
  dfuso: {
    service_key: "dfuso",
    service_type: "T-Delivere",
    variant: "Fuso",
    service_label: "T-Delivere — Fuso",
    base_fare: 970000,
    per_km_rate: 8000,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 7200,
    per_minute_rate: 0,
    minimum_fare: 970000,
    platform_commission_percent: 10,
    surge_multiplier: 1.0,
    is_active: true,
  },
  // T-Mart (belanja harian): ongkir = tarif Delivery Motor persis.
  tmart: {
    service_key: "tmart",
    service_type: "T-Mart",
    variant: "Belanja harian",
    service_label: "T-Mart — Belanja harian",
    base_fare: 3000,
    per_km_rate: 1350,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 1260,
    per_minute_rate: 0,
    minimum_fare: 3000,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  // T-Shop (personal shopper): ongkir = tarif Delivery Motor + biaya
  // belanja Rp5.000 (dilebur ke dasar: 8.000). Harga barang dibayar
  // pelanggan ke driver saat barang diterima (tunai, v1).
  tshop: {
    service_key: "tshop",
    service_type: "T-Shop",
    variant: "Personal shopper",
    service_label: "T-Shop — Personal shopper",
    base_fare: 8000,
    per_km_rate: 1350,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 1260,
    per_minute_rate: 0,
    minimum_fare: 8000,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
  // Ongkir T-Food AKTIF sejak ITEM 3 (11 Des 2026, migrasi 031).
  // KOMISI MERCHANT = 0 — BELUM DIPUTUSKAN Andrea.
  tfood: {
    service_key: "tfood",
    service_type: "T-Food",
    variant: "Pemesanan makanan",
    service_label: "T-Food — Ongkir Antar Makanan",
    base_fare: 3000,
    per_km_rate: 1800,
    tier_threshold_km: 10,
    per_km_rate_after_tier: 1600,
    per_minute_rate: 0,
    minimum_fare: 3000,
    platform_commission_percent: 5,
    surge_multiplier: 1.0,
    is_active: true,
  },
};

// Tier HEMAT T-Bike/T-Car (Andrea 12 Des 2026 12:46 WIB): Hemat
// 10% lebih murah dari Cepat = 90% tarif perjalanan Cepat, biaya
// jasa aplikasi Rp2.000 tetap penuh sesudahnya. Layanan turunan
// server: TIDAK ada baris DB/migrasi — tarifnya selalu dihitung
// dari tarif Cepat yang berlaku (DB admin atau fallback), jadi
// perubahan tarif Cepat otomatis diikuti Hemat. Komisi sama 5%
// (driver 95% dari tarif Hemat penuh sebelum voucher), dispatch
// kendaraan sama (motor standar / mobil biasa), batas 300 km di
// katalog publik. Contoh 5 km: T-Bike Cepat Rp16.250 -> Hemat
// Rp14.625 (+jasa = Rp16.625); T-Car Cepat Rp30.500 -> Hemat
// Rp27.450 (+jasa = Rp29.450).
export const DERIVED_TARIFFS = {
  motor_hemat: {
    of: "motor",
    factor: 0.9,
    service_type: "T-Bike",
    variant: "Ojek Motor Hemat",
    service_label: "T-Bike — Hemat",
  },
  car_hemat: {
    of: "hemat",
    factor: 0.9,
    service_type: "T-Car",
    variant: "Mobil Hemat Tier",
    service_label: "T-Car — Hemat",
  },
};

// Terima service_type/variant dari klien ATAU service_key langsung.
export function resolveServiceKey(service_type, variant) {
  const st = String(service_type ?? "").trim();
  const v = String(variant ?? "").trim();
  if (FALLBACK_TARIFFS[st] || DERIVED_TARIFFS[st]) return st; // klien mengirim service_key langsung
  const byVariant = {
    "Ojek Motor": "motor",
    "Ojek Motor Hemat": "motor_hemat",
    "Mobil Hemat Tier": "car_hemat",
    Motor: "motor",
    "Motor Comfort": "bike_comfort",
    Comfort: "bike_comfort",
    "Mobil Hemat": "hemat",
    Hemat: "hemat",
    "Mobil XL": "xl",
    XL: "xl",
    "Delivery Motor": "dmotor",
    "Delivery Mobil": "dmobil",
    "Delivery Hemat": "dhemat",
    Pickup: "dpickup",
    "Small Box": "dbox",
    Van: "dvan",
    "Engkel (CDE)": "dcde",
    Engkel: "dcde",
    CDE: "dcde",
    CDD: "dcdd",
    Fuso: "dfuso",
    "Belanja harian": "tmart",
    "Personal shopper": "tshop",
    "Pemesanan makanan": "tfood",
  };
  if (byVariant[v]) return byVariant[v];
  if (st === "T-Bike") return v.toLowerCase().includes("comfort") ? "bike_comfort" : "motor";
  if (st === "T-Car") return v.toLowerCase().includes("xl") ? "xl" : "hemat";
  if (st === "T-Delivere") {
    const lv = v.toLowerCase();
    if (lv.includes("hemat")) return "dhemat";
    if (lv.includes("pickup")) return "dpickup";
    if (lv.includes("box")) return "dbox";
    if (lv.includes("van")) return "dvan";
    if (lv.includes("engkel") || lv.includes("cde")) return "dcde";
    if (lv.includes("cdd")) return "dcdd";
    if (lv.includes("fuso")) return "dfuso";
    return lv.includes("mobil") ? "dmobil" : "dmotor";
  }
  if (st === "T-Mart") return "tmart";
  if (st === "T-Shop") return "tshop";
  if (st === "T-Food") return "tfood";
  return null; // tidak dikenal -> tanpa tarif
}

export async function getTariff(serviceKey, client = null) {
  const derived = DERIVED_TARIFFS[serviceKey];
  if (derived) {
    const base = await getTariff(derived.of, client);
    if (!base) return null;
    return {
      ...base,
      service_key: serviceKey,
      service_type: derived.service_type,
      variant: derived.variant,
      service_label: derived.service_label,
      base_fare: Math.round(base.base_fare * derived.factor),
      per_km_rate: Math.round(base.per_km_rate * derived.factor),
      per_km_rate_after_tier: Math.round(
        (base.per_km_rate_after_tier ?? base.per_km_rate) * derived.factor,
      ),
      minimum_fare: Math.round((base.minimum_fare ?? base.base_fare) * derived.factor),
      derived_from: derived.of,
      derived_factor: derived.factor,
    };
  }
  try {
    const { rows } = await (client && typeof client.query === "function" ? client.query.bind(client) : query)(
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
  } catch (err) {
    // Di dalam transaksi uang (client diberikan) kegagalan DB TIDAK
    // boleh jatuh diam-diam ke komisi fallback (audit kritis 9).
    if (client && typeof client.query === "function") throw err;
    // DB/tabel/kolom baru belum ada -> fallback konstanta (bukan error).
  }
  // Fallback juga menghormati is_active: layanan nonaktif tetap
  // tanpa tarif walaupun nilai ongkirnya sudah terdefinisi.
  const fallback = FALLBACK_TARIFFS[serviceKey];
  return fallback && fallback.is_active !== false ? fallback : null;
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

// Hitung tarif. Mengembalikan null bila layanan belum punya tarif aktif.
export async function calculateFare(serviceKey, distanceKm) {
  const tariff = await getTariff(serviceKey);
  if (!tariff) return null;
  const km = Math.max(0, Number(distanceKm) || 0);
  const derived = DERIVED_TARIFFS[serviceKey];
  let total;
  if (derived) {
    // Persis 90% total Cepat (termasuk minimumnya), dibulatkan ke
    // rupiah — bukan tarif turunan yang dibulatkan per komponen.
    const baseFare = await calculateFare(derived.of, km);
    if (!baseFare) return null;
    total = Math.round(baseFare.total * derived.factor);
  } else {
    total = Math.max(tieredTotal(tariff, km), tariff.minimum_fare);
  }
  const snapshot = {
    service_key: serviceKey,
    variant: tariff.variant ?? DERIVED_TARIFFS[serviceKey]?.variant ?? FALLBACK_TARIFFS[serviceKey]?.variant ?? null,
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

// Total contoh (termasuk biaya jasa) untuk banyak layanan pada satu
// jarak — dipakai halaman server component (layanan/kalkulator)
// supaya harga tampil dihitung server dari tarif DB yang berlaku,
// sama persis dengan fare-quote/order, tanpa konstanta tarif di
// bundle klien (temuan audit 8). Satu query listTariffs(); layanan
// tanpa baris DB memakai fallback, baris nonaktif -> null, layanan
// turunan (Hemat) lewat calculateFare. Mengembalikan Map
// service_key -> total termasuk APP_FEE | null.
function exampleTotalsFromRows(rows, serviceIds, distanceKm) {
  const byKey = new Map(rows.map((r) => [r.service_key, r]));
  const baseTotal = (id) => {
    const row = byKey.get(id) ?? FALLBACK_TARIFFS[id] ?? null;
    if (!row || row.is_active === false) return null;
    const minimum = Number(row.minimum_fare ?? row.base_fare);
    return Math.max(tieredTotal(row, distanceKm), minimum);
  };
  const out = new Map();
  for (const id of serviceIds) {
    const derived = DERIVED_TARIFFS[id];
    if (derived) {
      // Sama persis calculateFare turunan: 90% total Cepat termasuk
      // minimumnya — dihitung dari baris yang sama, tanpa query DB
      // tambahan per layanan (klik Kalkulator terasa lambat).
      const base = baseTotal(derived.of);
      out.set(id, base == null ? null : Math.round(base * derived.factor) + APP_FEE);
      continue;
    }
    const total = baseTotal(id);
    out.set(id, total == null ? null : total + APP_FEE);
  }
  return out;
}

export async function exampleFareTotals(serviceIds, distanceKm) {
  const rows = await listTariffs();
  return exampleTotalsFromRows(rows, serviceIds, distanceKm);
}

// Beberapa jarak sekaligus dengan SATU query tarif (halaman
// Kalkulator 5+10 km): dulu dua panggilan exampleFareTotals
// menembak DB dua kali dan klik terasa tidak merespons.
export async function exampleFareTotalsMulti(serviceIds, distancesKm) {
  const rows = await listTariffs();
  return distancesKm.map((km) => exampleTotalsFromRows(rows, serviceIds, km));
}

// Gabung update tarif admin (temuan audit 7): field yang dikirim
// admin dipakai apa adanya; field yang TIDAK dikirim mempertahankan
// nilai baris DB yang ada, atau fallback bila belum ada baris.
// Menyimpan form tanpa mengubah menghasilkan nilai yang persis sama
// dengan yang berlaku — tier/komisi/per-menit/status aktif tidak
// pernah tereset diam-diam. surge_multiplier tidak di sini: selalu
// dipaksa 1.00 oleh route (kebijakan yang ditampilkan di form).
export function mergeTariffUpdate(body, existing, fallback) {
  const pick = (field, fallbackValue) =>
    body?.[field] != null ? Number(body[field])
      : existing?.[field] != null ? Number(existing[field])
        : fallbackValue;
  const baseFare = pick("base_fare", fallback.base_fare);
  const perKmRate = pick("per_km_rate", fallback.per_km_rate);
  return {
    base_fare: baseFare,
    per_km_rate: perKmRate,
    per_minute_rate: pick("per_minute_rate", fallback.per_minute_rate ?? 0),
    tier_threshold_km: pick("tier_threshold_km", fallback.tier_threshold_km ?? 10),
    per_km_rate_after_tier: pick(
      "per_km_rate_after_tier",
      fallback.per_km_rate_after_tier ?? perKmRate,
    ),
    minimum_fare: pick("minimum_fare", fallback.minimum_fare ?? baseFare),
    platform_commission_percent: pick(
      "platform_commission_percent",
      Number(fallback.platform_commission_percent ?? 5),
    ),
    is_active: typeof body?.is_active === "boolean"
      ? body.is_active
      : existing ? existing.is_active !== false : fallback.is_active !== false,
  };
}
