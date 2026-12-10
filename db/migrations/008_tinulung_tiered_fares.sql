-- 008_tinulung_tiered_fares.sql — Tarif bertingkat (DIPUTUSKAN 10 Des 2026).
-- Menggantikan rumus Nujek x80% lurus per km yang terlalu mahal untuk trip
-- antarkota se-Karesidenan Madiun (rute terjauh Pacitan-Ngawi 147,6 km).
-- Rumus baru: total = base + per_km * min(jarak, 10 km)
--              + per_km_setelah_ambang * max(jarak - 10 km, 0)
-- 10 km pertama pakai tarif lama; setelah 10 km per-km lebih murah.
--   T-Bike (Motor)          : 6.160 + 2.640/km, lalu 1.900/km
--   T-Car Hemat             : 11.440 + 6.160/km, lalu 3.200/km
--   T-Car XL (= 1,2x Hemat) : 13.728 + 7.392/km, lalu 3.840/km
--   T-Delivere Motor (70%)  : 4.312 + 1.848/km, lalu 1.330/km
--   T-Delivere Mobil (75%)  : 8.580 + 4.620/km, lalu 2.400/km
--   T-Food                  : Segera, tanpa tarif (is_active = false)
-- Surge tetap 1.00, komisi platform tetap 5% (driver 95%).
-- Idempotent: aman dijalankan ulang.
-- CATATAN: migrasi ini juga memperbaiki ketidaksesuaian service_key lama:
-- seed 001 memakai 't-bike'/'t-car-hemat'/dst, sedangkan kode memakai
-- 'motor'/'hemat'/dst — akibatnya tarif DB tidak pernah terpakai order
-- (selalu jatuh ke fallback konstanta). Kunci lama diubah ke kunci kode.

-- 1. Kolom baru untuk ambang tingkat dan tarif setelah ambang.
ALTER TABLE tinulung_tariff_configurations
    ADD COLUMN IF NOT EXISTS tier_threshold_km numeric(6, 2) NOT NULL DEFAULT 10
        CHECK (tier_threshold_km >= 0);
ALTER TABLE tinulung_tariff_configurations
    ADD COLUMN IF NOT EXISTS per_km_rate_after_tier int NOT NULL DEFAULT 0
        CHECK (per_km_rate_after_tier >= 0);

-- 2. Samakan service_key seed lama dengan kunci yang dipakai kode.
--    Dijaga: hanya ubah bila kunci tujuan belum ada.
UPDATE tinulung_tariff_configurations SET service_key = 'motor'
 WHERE service_key = 't-bike'
   AND NOT EXISTS (SELECT 1 FROM tinulung_tariff_configurations WHERE service_key = 'motor');
UPDATE tinulung_tariff_configurations SET service_key = 'hemat'
 WHERE service_key = 't-car-hemat'
   AND NOT EXISTS (SELECT 1 FROM tinulung_tariff_configurations WHERE service_key = 'hemat');
UPDATE tinulung_tariff_configurations SET service_key = 'xl'
 WHERE service_key = 't-car-xl'
   AND NOT EXISTS (SELECT 1 FROM tinulung_tariff_configurations WHERE service_key = 'xl');
UPDATE tinulung_tariff_configurations SET service_key = 'dmotor'
 WHERE service_key = 't-delivere-motor'
   AND NOT EXISTS (SELECT 1 FROM tinulung_tariff_configurations WHERE service_key = 'dmotor');
UPDATE tinulung_tariff_configurations SET service_key = 'dmobil'
 WHERE service_key = 't-delivere-mobil'
   AND NOT EXISTS (SELECT 1 FROM tinulung_tariff_configurations WHERE service_key = 'dmobil');

-- 3. Isi tarif setelah ambang (10 km) untuk 5 layanan bertarif.
UPDATE tinulung_tariff_configurations
   SET tier_threshold_km = 10,
       per_km_rate_after_tier = CASE service_key
           WHEN 'motor'  THEN 1900
           WHEN 'hemat'  THEN 3200
           WHEN 'xl'     THEN 3840
           WHEN 'dmotor' THEN 1330
           WHEN 'dmobil' THEN 2400
           ELSE per_km_rate_after_tier
       END,
       updated_at = now()
 WHERE service_key IN ('motor', 'hemat', 'xl', 'dmotor', 'dmobil');

-- 4. Pastikan baris tarif bertarif ada (bila tabel pernah kosong).
INSERT INTO tinulung_tariff_configurations
    (service_key, service_label, base_fare, per_km_rate, per_minute_rate,
     tier_threshold_km, per_km_rate_after_tier,
     minimum_fare, platform_commission_percent, surge_multiplier, is_active)
VALUES
    ('motor',  'T-Bike (Motor)',   6160, 2640, 0, 10, 1900,  6160, 5, 1.00, true),
    ('hemat',  'T-Car Hemat',     11440, 6160, 0, 10, 3200, 11440, 5, 1.00, true),
    ('xl',     'T-Car XL',        13728, 7392, 0, 10, 3840, 13728, 5, 1.00, true),
    ('dmotor', 'T-Delivere Motor', 4312, 1848, 0, 10, 1330,  4312, 5, 1.00, true),
    ('dmobil', 'T-Delivere Mobil', 8580, 4620, 0, 10, 2400,  8580, 5, 1.00, true)
ON CONFLICT (service_key) DO UPDATE SET
    tier_threshold_km       = EXCLUDED.tier_threshold_km,
    per_km_rate_after_tier  = EXCLUDED.per_km_rate_after_tier,
    updated_at              = now();

COMMENT ON TABLE tinulung_tariff_configurations IS
    'Parameter tarif per layanan/varian. Rumus BERTINGKAT (10 Des 2026): total = max(base + min(jarak,10) x per_km + max(jarak-10,0) x per_km_setelah_ambang + durasi x per_minute, minimum). Surge TIDAK dipakai (tetap 1.00).';
