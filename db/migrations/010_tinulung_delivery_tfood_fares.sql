-- 010_tinulung_delivery_tfood_fares.sql — Harga delivery & ongkir T-Food
-- di bawah Gojek (DIPUTUSKAN 10 Des 2026).
-- Patokan yang dipakai:
--   GoSend Madiun: Rp2.000/km, minimum Rp10.000; GoSend Instant maks ~40 km;
--   GoSend Car mulai dari Rp26.000.
--   GoFood Madiun Zona I: ongkir ~ tarif motor (maks Rp2.300/km) + biaya
--   layanan Rp2.500 + jasa aplikasi ~Rp3.000 -> 3 km ~Rp12.400,
--   5 km ~Rp17.000, 10 km ~Rp28.500.
-- Perubahan:
--   1. Delivery Motor 70% -> 60% dari total T-Bike (supaya di bawah GoSend
--      di semua jarak, termasuk 5 km): 3.000 + 1.350/km, lalu 1.260/km
--      setelah 10 km. Delivery Mobil TIDAK BERUBAH (tetap 75% total Hemat;
--      sudah di bawah GoSend Car di semua jarak). T-Bike, Hemat, XL juga
--      TIDAK BERUBAH.
--   2. T-Food (ongkir antar makanan) BARU: 3.000 + 1.800/km, lalu 1.600/km
--      setelah 10 km — TAPI is_active = false: ongkirnya terdefinisi di
--      sistem tarif, layanan tetap "Segera" dan BELUM bisa dipesan (belum
--      ada merchant). API tarif publik menyaring baris nonaktif; order
--      T-Food ditolak server dengan NO_TARIFF sampai layanan diluncurkan.
-- Rumus tetap bertingkat, ambang tetap 10 km:
-- total = base + per_km * min(jarak, 10 km)
--         + per_km_setelah_ambang * max(jarak - 10 km, 0)
-- Total contoh yang dihasilkan (sama persis dengan app/lib/fares.js dan
-- app/lib/tinulung-fare.js):
--   Delivery Motor (60% T-Bike):
--     5 km    : Rp9.750
--     10 km   : Rp16.500
--     33,9 km : Rp46.614
--     147,6 km: Rp189.876
--   Ongkir T-Food (terdefinisi, nonaktif):
--     3 km    : Rp8.400
--     5 km    : Rp12.000
--     10 km   : Rp21.000
--     33,9 km : Rp59.240
--     147,6 km: Rp241.160
--   Delivery Mobil, T-Bike, Hemat, XL: TIDAK BERUBAH
--     (5 km: DMobil 22.875, Motor 16.250, Hemat 30.500, XL 36.600).
-- Surge tetap 1.00, komisi platform tetap 5% (driver 95%).
-- Idempotent: aman dijalankan ulang.

-- 1. Perbarui nilai Delivery Motor (kunci dmotor) menjadi 60% T-Bike.
UPDATE tinulung_tariff_configurations
   SET base_fare = 3000,
       per_km_rate = 1350,
       tier_threshold_km = 10,
       per_km_rate_after_tier = 1260,
       minimum_fare = 3000,
       updated_at = now()
 WHERE service_key = 'dmotor';

-- 2. Tambahkan baris ongkir T-Food (nonaktif — layanan tetap "Segera").
INSERT INTO tinulung_tariff_configurations
    (service_key, service_label, base_fare, per_km_rate, per_minute_rate,
     tier_threshold_km, per_km_rate_after_tier,
     minimum_fare, platform_commission_percent, surge_multiplier, is_active)
VALUES
    ('tfood', 'T-Food — Ongkir Antar Makanan', 3000, 1800, 0, 10, 1600, 3000, 5, 1.00, false)
ON CONFLICT (service_key) DO UPDATE SET
    service_label           = EXCLUDED.service_label,
    base_fare               = EXCLUDED.base_fare,
    per_km_rate             = EXCLUDED.per_km_rate,
    tier_threshold_km       = EXCLUDED.tier_threshold_km,
    per_km_rate_after_tier  = EXCLUDED.per_km_rate_after_tier,
    minimum_fare            = EXCLUDED.minimum_fare,
    platform_commission_percent = 5,
    surge_multiplier        = 1.00,
    is_active               = false,
    updated_at              = now();

COMMENT ON TABLE tinulung_tariff_configurations IS
    'Parameter tarif per layanan/varian. Rumus BERTINGKAT di bawah Gojek (10 Des 2026): total = max(base + min(jarak,10) x per_km + max(jarak-10,0) x per_km_setelah_ambang + durasi x per_minute, minimum). Delivery Motor = 60% total T-Bike (di bawah GoSend Madiun). Ongkir T-Food terdefinisi (3.000 + 1.800/km, lalu 1.600/km) tapi is_active = false sampai merchant T-Food diluncurkan. Surge TIDAK dipakai (tetap 1.00).';
