-- 009_tinulung_below_gojek_fares.sql — Tarif baru di bawah Gojek
-- di semua jarak (DIPUTUSKAN 10 Des 2026).
-- Tarif bertingkat 008 hanya membenahi jarak jauh; di 5 dan 10 km Tinulung
-- masih lebih mahal dari Gojek. Patokan Gojek Madiun Zona I:
-- GoRide ~Rp5.000+Rp2.300/km, GoCar ~Rp12.000+Rp4.000/km (cocok dengan
-- harga terukur 33,9 km: GoRide Rp83.000, GoCar Rp148.000).
-- Rumus tetap bertingkat, ambang tetap 10 km:
-- total = base + per_km * min(jarak, 10 km)
--         + per_km_setelah_ambang * max(jarak - 10 km, 0)
--   T-Bike (Motor)          : 5.000 + 2.250/km, lalu 2.100/km
--   T-Car Hemat             : 11.000 + 3.900/km, lalu 3.600/km
--   T-Car XL (= 1,2x Hemat) : 13.200 + 4.680/km, lalu 4.320/km
--   T-Delivere Motor (70%)  : 3.500 + 1.575/km, lalu 1.470/km
--   T-Delivere Mobil (75%)  : 8.250 + 2.925/km, lalu 2.700/km
--   T-Food                  : Segera, tanpa tarif (is_active = false)
-- Total contoh yang dihasilkan (sama persis dengan app/lib/fares.js):
--   5 km    : Motor 16.250, Hemat 30.500, XL 36.600, DMotor 11.375, DMobil 22.875
--   10 km   : Motor 27.500, Hemat 50.000, XL 60.000, DMotor 19.250, DMobil 37.500
--   33,9 km : Motor 77.690, Hemat 136.040, XL 163.248, DMotor 54.383, DMobil 102.030
--   109,7 km: Motor 236.870, Hemat 408.920 (XL/DMotor/DMobil ikut pengali)
--   147,6 km: Motor 316.460, Hemat 545.360, XL 654.432, DMotor 221.522, DMobil 409.020
-- Surge tetap 1.00, komisi platform tetap 5% (driver 95%).
-- Idempotent: aman dijalankan ulang.

-- 1. Perbarui nilai tarif untuk 5 layanan bertarif (ambang tetap 10).
UPDATE tinulung_tariff_configurations
   SET base_fare = CASE service_key
           WHEN 'motor'  THEN 5000
           WHEN 'hemat'  THEN 11000
           WHEN 'xl'     THEN 13200
           WHEN 'dmotor' THEN 3500
           WHEN 'dmobil' THEN 8250
           ELSE base_fare
       END,
       per_km_rate = CASE service_key
           WHEN 'motor'  THEN 2250
           WHEN 'hemat'  THEN 3900
           WHEN 'xl'     THEN 4680
           WHEN 'dmotor' THEN 1575
           WHEN 'dmobil' THEN 2925
           ELSE per_km_rate
       END,
       tier_threshold_km = 10,
       per_km_rate_after_tier = CASE service_key
           WHEN 'motor'  THEN 2100
           WHEN 'hemat'  THEN 3600
           WHEN 'xl'     THEN 4320
           WHEN 'dmotor' THEN 1470
           WHEN 'dmobil' THEN 2700
           ELSE per_km_rate_after_tier
       END,
       minimum_fare = CASE service_key
           WHEN 'motor'  THEN 5000
           WHEN 'hemat'  THEN 11000
           WHEN 'xl'     THEN 13200
           WHEN 'dmotor' THEN 3500
           WHEN 'dmobil' THEN 8250
           ELSE minimum_fare
       END,
       updated_at = now()
 WHERE service_key IN ('motor', 'hemat', 'xl', 'dmotor', 'dmobil');

-- 2. Pastikan baris tarif bertarif ada (bila tabel pernah kosong).
INSERT INTO tinulung_tariff_configurations
    (service_key, service_label, base_fare, per_km_rate, per_minute_rate,
     tier_threshold_km, per_km_rate_after_tier,
     minimum_fare, platform_commission_percent, surge_multiplier, is_active)
VALUES
    ('motor',  'T-Bike (Motor)',   5000, 2250, 0, 10, 2100,  5000, 5, 1.00, true),
    ('hemat',  'T-Car Hemat',     11000, 3900, 0, 10, 3600, 11000, 5, 1.00, true),
    ('xl',     'T-Car XL',        13200, 4680, 0, 10, 4320, 13200, 5, 1.00, true),
    ('dmotor', 'T-Delivere Motor', 3500, 1575, 0, 10, 1470,  3500, 5, 1.00, true),
    ('dmobil', 'T-Delivere Mobil', 8250, 2925, 0, 10, 2700,  8250, 5, 1.00, true)
ON CONFLICT (service_key) DO UPDATE SET
    base_fare               = EXCLUDED.base_fare,
    per_km_rate             = EXCLUDED.per_km_rate,
    tier_threshold_km       = EXCLUDED.tier_threshold_km,
    per_km_rate_after_tier  = EXCLUDED.per_km_rate_after_tier,
    minimum_fare            = EXCLUDED.minimum_fare,
    updated_at              = now();

COMMENT ON TABLE tinulung_tariff_configurations IS
    'Parameter tarif per layanan/varian. Rumus BERTINGKAT di bawah Gojek (10 Des 2026): total = max(base + min(jarak,10) x per_km + max(jarak-10,0) x per_km_setelah_ambang + durasi x per_minute, minimum). Surge TIDAK dipakai (tetap 1.00).';
