-- 011_tinulung_new_services.sql — 4 layanan baru prioritas tinggi Gojek
-- (DIPUTUSKAN 10 Des 2026, "Tambah semua prioritas tinggi").
--
-- 1. T-Bike Comfort = 1,05x total T-Bike (motor besar: NMAX, PCX, Aerox,
--    ADV, Vario 160, dsb.). Karena kolom tarif integer, nilai 1,05x
--    dibulatkan ke rupiah terdekat: dasar 5.250, 2.363/km, 2.205/km
--    setelah 10 km. Total yang dihasilkan selisih MAKS Rp5 dari 1,05x
--    persis (5 km Rp17.065 vs Rp17.063; 10 km Rp28.880 vs Rp28.875;
--    33,9 km Rp81.580 vs Rp81.575). Patokan Gojek: GoRide Comfort
--    terukur Rp84.000 di 33,9 km di Madiun.
--    Dispatch T-Bike Comfort HANYA ke driver MOTOR dengan
--    vehicle_category = 'comfort' (lihat tinulung-dispatch.js).
-- 2. T-Delivere Hemat (Same Day) = 70% total Delivery Motor: dasar 2.100,
--    945/km, 882/km setelah 10 km. Batas WAJIB (ditegakkan API order):
--    maks berat 5 kg, maks jarak 15 km. Tanpa batching di v1.
--    Patokan Gojek: GoSend Same Day tidak ada di Madiun.
-- 3. T-Mart (belanja harian): ongkir = tarif Delivery Motor persis
--    (3.000 + 1.350/km, lalu 1.260/km setelah 10 km).
-- 4. T-Shop (personal shopper): ongkir = tarif Delivery Motor + biaya
--    belanja Rp5.000 (dilebur ke dasar: 8.000 + 1.350/km, lalu 1.260/km).
--    Harga barang dibayar pelanggan ke driver saat barang diterima
--    (tunai, v1) — tanpa escrow/talangan.
-- Tarif layanan lama (motor, hemat, xl, dmotor, dmobil, tfood) TIDAK
-- DIUBAH. Surge tetap 1.00, komisi platform tetap 5% (driver 95%).
-- Total contoh yang dihasilkan (sama persis dengan app/lib/fares.js dan
-- app/lib/tinulung-fare.js):
--   T-Bike Comfort:  5 km Rp17.065 | 10 km Rp28.880 | 33,9 km Rp81.580
--   Delivery Hemat:  5 km Rp6.825  | 10 km Rp11.550 | 15 km Rp15.960
--   T-Mart:          5 km Rp9.750  | 10 km Rp16.500 | 33,9 km Rp46.614
--   T-Shop:          5 km Rp14.750 | 10 km Rp21.500 | 33,9 km Rp51.614
-- Idempotent: aman dijalankan ulang.

-- 1. Baris tarif untuk 4 layanan baru.
INSERT INTO tinulung_tariff_configurations
    (service_key, service_label, base_fare, per_km_rate, per_minute_rate,
     tier_threshold_km, per_km_rate_after_tier,
     minimum_fare, platform_commission_percent, surge_multiplier, is_active)
VALUES
    ('bike_comfort', 'T-Bike — Motor Comfort', 5250, 2363, 0, 10, 2205, 5250, 5, 1.00, true),
    ('dhemat', 'T-Delivere — Delivery Hemat (Same Day)', 2100, 945, 0, 10, 882, 2100, 5, 1.00, true),
    ('tmart', 'T-Mart — Belanja harian', 3000, 1350, 0, 10, 1260, 3000, 5, 1.00, true),
    ('tshop', 'T-Shop — Personal shopper', 8000, 1350, 0, 10, 1260, 8000, 5, 1.00, true)
ON CONFLICT (service_key) DO UPDATE SET
    service_label           = EXCLUDED.service_label,
    base_fare               = EXCLUDED.base_fare,
    per_km_rate             = EXCLUDED.per_km_rate,
    tier_threshold_km       = EXCLUDED.tier_threshold_km,
    per_km_rate_after_tier  = EXCLUDED.per_km_rate_after_tier,
    minimum_fare            = EXCLUDED.minimum_fare,
    platform_commission_percent = 5,
    surge_multiplier        = 1.00,
    is_active               = EXCLUDED.is_active,
    updated_at              = now();

-- 2. Kolom pendukung order: toko + daftar belanja + perkiraan harga barang
--    (T-Mart/T-Shop) dan berat paket (T-Delivere Hemat).
ALTER TABLE tinulung_orders
    ADD COLUMN IF NOT EXISTS store_name text,
    ADD COLUMN IF NOT EXISTS shopping_list text,
    ADD COLUMN IF NOT EXISTS goods_estimate int CHECK (goods_estimate IS NULL OR goods_estimate >= 0),
    ADD COLUMN IF NOT EXISTS package_weight_kg numeric(6, 2) CHECK (package_weight_kg IS NULL OR package_weight_kg > 0);

-- 3. Perluas service_type order: T-Mart dan T-Shop adalah service_type baru
--    (T-Bike Comfort tetap service_type 'T-Bike', T-Delivere Hemat tetap
--    'T-Delivere' — keduanya varian). Hapus CHECK lama berdasarkan definisi,
--    lalu pasang CHECK baru; idempotent (tidak menambah bila sudah ada).
DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'tinulung_orders'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%service_type%'
          AND conname <> 'tinulung_orders_service_type_check'
    LOOP
        EXECUTE 'ALTER TABLE tinulung_orders DROP CONSTRAINT ' || quote_ident(r.conname);
    END LOOP;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'tinulung_orders'::regclass
          AND conname = 'tinulung_orders_service_type_check'
          AND pg_get_constraintdef(oid) LIKE '%T-Mart%'
    ) THEN
        -- Hapus CHECK service_type lama bila masih bernama itu tapi
        -- belum memuat T-Mart/T-Shop, lalu pasang yang baru.
        ALTER TABLE tinulung_orders DROP CONSTRAINT IF EXISTS tinulung_orders_service_type_check;
        ALTER TABLE tinulung_orders
            ADD CONSTRAINT tinulung_orders_service_type_check
            CHECK (service_type IN ('T-Bike', 'T-Car', 'T-Delivere', 'T-Food', 'T-Mart', 'T-Shop'));
    END IF;
END $$;

-- 4. Kategori kendaraan driver: 'standard' (semua driver lama) atau
--    'comfort' (motor besar: NMAX, PCX, Aerox, ADV, Vario 160, dsb.).
--    Dipilih saat pendaftaran driver (hanya untuk MOTOR); driver lama
--    bermotor besar ditandai admin. Dispatch T-Bike Comfort hanya ke
--    driver MOTOR + comfort.
ALTER TABLE tinulung_drivers
    ADD COLUMN IF NOT EXISTS vehicle_category text NOT NULL DEFAULT 'standard'
        CHECK (vehicle_category IN ('standard', 'comfort'));

COMMENT ON TABLE tinulung_tariff_configurations IS
    'Parameter tarif per layanan/varian. Rumus BERTINGKAT di bawah Gojek (10 Des 2026): total = max(base + min(jarak,10) x per_km + max(jarak-10,0) x per_km_setelah_ambang + durasi x per_minute, minimum). Layanan baru 011: T-Bike Comfort 1,05x T-Bike (5.250 + 2.363/km, lalu 2.205/km; dibulatkan, maks selisih Rp5), T-Delivere Hemat 70% Delivery Motor (2.100 + 945/km, lalu 882/km; maks 5 kg / 15 km), T-Mart = ongkir Delivery Motor, T-Shop = ongkir Delivery Motor + biaya belanja Rp5.000 (dasar 8.000). Surge TIDAK dipakai (tetap 1.00).';
