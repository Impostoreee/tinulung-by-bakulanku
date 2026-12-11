-- 031 — T-Food MVP: merchant + menu makanan (11 Des 2026).
-- Fondasi T-Food: admin mendata merchant (warung/resto/kafe) + menu
-- beserta harganya; wizard pelanggan memilih merchant -> menu -> jumlah.
-- Order T-Food tetap order biasa (service_type 'T-Food') dengan detail
-- item (merchant + menu + jumlah + harga) di fare_snapshot.food_order
-- (lihat patch orders route di laporan ITEM 3); TIDAK ada kolom items
-- di tinulung_orders.
-- KOMISI MERCHANT = 0 (BELUM DIPUTUSKAN Andrea): tidak ada kolom
-- komisi di tabel ini; merchant dibayar penuh harga menu, driver
-- dibayar dari ongkir (bagi hasil ongkir 95%/5% seperti layanan lain).
-- Jangan tambahkan kolom komisi sebelum Andrea memutuskan.
-- Tarif T-Food diaktifkan di sini (baris migrasi 010 is_active=false):
-- ongkir dasar Rp3.000 + Rp1.800/km, lalu Rp1.600/km setelah 10 km.
-- BELUM diterapkan ke VPS; terapkan dulu sebelum deploy kode T-Food.
CREATE TABLE IF NOT EXISTS tinulung_food_merchants (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nama       text NOT NULL,
    alamat     text NOT NULL DEFAULT '',
    jam_buka   text NOT NULL DEFAULT '',
    jam_tutup  text NOT NULL DEFAULT '',
    aktif      boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tinulung_food_menus (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id uuid NOT NULL REFERENCES tinulung_food_merchants (id) ON DELETE CASCADE,
    nama        text NOT NULL,
    harga       int NOT NULL CHECK (harga >= 0),
    kategori    text NOT NULL DEFAULT '',
    aktif       boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tinulung_food_menus_merchant
    ON tinulung_food_menus (merchant_id, aktif, nama);

COMMENT ON TABLE tinulung_food_merchants IS
  'Merchant T-Food (warung/resto/kafe). KOMISI MERCHANT = 0 — belum diputuskan Andrea; jangan tambah kolom komisi sebelum ada keputusan.';
COMMENT ON TABLE tinulung_food_menus IS
  'Menu per merchant T-Food. Harga = harga jual ke pelanggan (penuh ke merchant, komisi 0 — belum diputuskan Andrea).';

-- Aktifkan tarif T-Food (baris dari migrasi 010, is_active=false):
-- ongkir mulai berlaku begitu migrasi ini jalan + deploy kode T-Food.
UPDATE tinulung_tariff_configurations
   SET is_active = true, updated_at = now()
 WHERE service_key = 'tfood';
