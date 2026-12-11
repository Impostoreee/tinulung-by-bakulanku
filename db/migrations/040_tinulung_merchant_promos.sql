-- 040 — T Merchant Batch F Fase 2: promo mandiri merchant (11 Des 2026).
-- Warung (MANAGER+) membuat promo diskon persen untuk makanannya
-- sendiri. Promo terbaik yang memenuhi syarat diterapkan OTOMATIS di
-- wizard T-Food (pelanggan tidak memilih); server menghitung ulang
-- dari DB saat order dibuat dan menolak 409 PROMO_UNAVAILABLE bila
-- promo yang dilihat pelanggan sudah tidak berlaku / diskonnya
-- berubah, supaya harga tidak berubah diam-diam.
--
-- ATURAN UANG (keputusan fase ini):
--   diskon warung ditanggung WARUNG (bukan Tinulung/driver).
--   komisi merchant = persen komisi x total makanan SETELAH diskon.
--   bersih merchant = (total sebelum diskon - diskon) - komisi.
--   Voucher ongkir Tinulung boleh digabung dan TIDAK mengubah dasar
--   komisi (tetap total makanan setelah diskon warung).
--   Patokan: makanan 50.000, promo 20% maks 8.000 -> diskon 8.000,
--   dibayar pelanggan 42.000, komisi 10% = 4.200, bersih 37.800.
--
-- SEMANTIK KOLOM SNAPSHOT ORDER (tinulung_orders):
--   merchant_food_total (037, TIDAK berubah arti)
--     = total DIBAYAR pelanggan untuk makanan SETELAH diskon warung
--       (= total sebelum diskon bila tanpa promo). Dasar komisi +
--       settle/statement lama tetap benar tanpa diubah.
--   merchant_food_total_before_discount (baru)
--     = total harga menu SEBELUM diskon warung. Terisi untuk semua
--       order T-Food baru (= merchant_food_total bila tanpa promo);
--       NULL = non-food / order lama sebelum backfill di bawah.
--   merchant_discount_amount (baru)
--     = diskon warung (Rp) yang benar-benar diberikan. 0 untuk order
--       T-Food tanpa promo; NULL = non-food.
--     Invarian: before_discount = merchant_food_total + discount.
--   merchant_promo_id (baru)
--     = promo yang dipakai, NULL bila tanpa promo. ON DELETE SET
--       NULL: promo yang sudah pernah dipakai tidak dihapus keras
--       oleh API (hanya dinonaktifkan), dan snapshot fare_snapshot
--       .food_order.merchant_promo {id, nama, persen_diskon,
--       discount_amount, min_belanja, maks_diskon} tetap menyimpan
--       riwayatnya walau baris promo kelak terhapus.
--   merchant_promo_quota_released_at (baru)
--     = penanda kuota promo order ini sudah dikembalikan karena
--       order batal sebelum selesai (tolak warung / timeout /
--       batal pelanggan/admin — semua lewat cancelOrderInTx).
--       NULL = kuota masih terpakai (atau order tanpa promo).
--       Pengembalian idempoten: UPDATE ... WHERE released_at IS
--       NULL, jadi batal/retry ganda tidak mengembalikan dua kali.
--
-- Kuota: kuota_terpakai naik ATOMIK saat order dibuat
-- (UPDATE ... WHERE aktif AND periode berlaku AND
-- (kuota IS NULL OR kuota_terpakai < kuota) di transaksi yang sama
-- dengan INSERT order) dan turun sekali saat order batal.
-- Periode promo inklusif kedua ujung: mulai_at <= now <= selesai_at.
--
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS / DROP CONSTRAINT
-- IF EXISTS / DROP TRIGGER IF EXISTS / backfill hanya baris kosong).
-- BELUM diterapkan ke VPS; terapkan dulu (sesudah 034-039) sebelum
-- deploy kode Batch F Fase 2 (orders route menulis kolom ini).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

-- ----------------------------------------------------------------------------
-- 1. Tabel promo per merchant/outlet
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_merchant_promos (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id    uuid NOT NULL
        REFERENCES tinulung_food_merchants (id) ON DELETE CASCADE,
    nama           text NOT NULL
        CHECK (char_length(btrim(nama)) BETWEEN 1 AND 120),
    persen_diskon  int NOT NULL
        CHECK (persen_diskon BETWEEN 1 AND 90),
    min_belanja    int NOT NULL DEFAULT 0
        CHECK (min_belanja >= 0),
    maks_diskon    int
        CHECK (maks_diskon IS NULL OR maks_diskon > 0),
    mulai_at       timestamptz NOT NULL,
    selesai_at     timestamptz NOT NULL
        CHECK (selesai_at > mulai_at),
    kuota          int
        CHECK (kuota IS NULL OR kuota > 0),
    kuota_terpakai int NOT NULL DEFAULT 0
        CHECK (kuota_terpakai >= 0),
    aktif          boolean NOT NULL DEFAULT true,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    CHECK (kuota IS NULL OR kuota_terpakai <= kuota)
);

-- Promo aktif satu outlet pada satu waktu (wizard + orders route).
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_promos_merchant_active
    ON tinulung_merchant_promos (merchant_id, aktif, mulai_at, selesai_at);

DROP TRIGGER IF EXISTS trg_tinulung_merchant_promos_updated_at
    ON tinulung_merchant_promos;
CREATE TRIGGER trg_tinulung_merchant_promos_updated_at
    BEFORE UPDATE ON tinulung_merchant_promos
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

COMMENT ON TABLE tinulung_merchant_promos IS
    'Promo diskon mandiri warung T-Food (Batch F Fase 2), per outlet. Diskon ditanggung warung; komisi merchant dihitung dari total makanan SETELAH diskon. Promo terbaik yang memenuhi min_belanja diterapkan otomatis di wizard; server memvalidasi ulang + klaim kuota atomik saat order dibuat (409 PROMO_UNAVAILABLE bila sudah tidak berlaku). Dikelola MANAGER+ lewat izin promo.manage.';
COMMENT ON COLUMN tinulung_merchant_promos.persen_diskon IS
    'Persen diskon dari total harga menu sebelum diskon, 1-90. Diskon = MIN(ROUND(total * persen / 100), maks_diskon bila ada, total).';
COMMENT ON COLUMN tinulung_merchant_promos.min_belanja IS
    'Minimal total harga menu SEBELUM diskon (Rp) supaya promo berlaku. 0 = tanpa minimal.';
COMMENT ON COLUMN tinulung_merchant_promos.maks_diskon IS
    'Batas atas diskon (Rp). NULL = tanpa batas (selain total belanja itu sendiri).';
COMMENT ON COLUMN tinulung_merchant_promos.mulai_at IS
    'Promo berlaku mulai waktu ini (inklusif): mulai_at <= now <= selesai_at.';
COMMENT ON COLUMN tinulung_merchant_promos.selesai_at IS
    'Promo berlaku sampai waktu ini (inklusif). Sesudahnya kedaluwarsa dan tidak ditampilkan/diterapkan.';
COMMENT ON COLUMN tinulung_merchant_promos.kuota IS
    'Kuota pemakaian maksimum. NULL = tanpa kuota. Naik atomik saat order dibuat, kembali sekali bila order batal sebelum selesai.';
COMMENT ON COLUMN tinulung_merchant_promos.kuota_terpakai IS
    'Kuota yang sedang terpakai order berjalan/selesai (order batal mengembalikannya). Tidak pernah melebihi kuota.';
COMMENT ON COLUMN tinulung_merchant_promos.aktif IS
    'Saklar promo. false = tidak ditampilkan ke pelanggan dan tidak bisa diterapkan, walau periodenya masih berjalan. Promo yang sudah pernah dipakai hanya dinonaktifkan, tidak dihapus keras.';

-- ----------------------------------------------------------------------------
-- 2. Kolom snapshot promo di tinulung_orders
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_orders
    ADD COLUMN IF NOT EXISTS merchant_promo_id uuid
        REFERENCES tinulung_merchant_promos (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS merchant_discount_amount int,
    ADD COLUMN IF NOT EXISTS merchant_food_total_before_discount int,
    ADD COLUMN IF NOT EXISTS merchant_promo_quota_released_at timestamptz;

ALTER TABLE tinulung_orders
    DROP CONSTRAINT IF EXISTS tinulung_orders_merchant_promo_check;
ALTER TABLE tinulung_orders
    ADD CONSTRAINT tinulung_orders_merchant_promo_check
    CHECK (
        (merchant_discount_amount IS NULL
         OR merchant_discount_amount >= 0)
        AND (merchant_food_total_before_discount IS NULL
             OR merchant_food_total_before_discount >= 0)
        -- Invarian snapshot: sebelum diskon = dibayar + diskon.
        AND (merchant_food_total_before_discount IS NULL
             OR merchant_food_total IS NULL
             OR merchant_discount_amount IS NULL
             OR merchant_food_total_before_discount
                = merchant_food_total + merchant_discount_amount)
        -- Catatan: merchant_promo_quota_released_at sengaja TIDAK
        -- diwajibkan berpasangan merchant_promo_id di constraint —
        -- FK ON DELETE SET NULL harus tetap bisa jalan bila baris
        -- promo kelak terhapus sesudah kuota order batal kembali.
    );

CREATE INDEX IF NOT EXISTS idx_tinulung_orders_merchant_promo
    ON tinulung_orders (merchant_promo_id)
    WHERE merchant_promo_id IS NOT NULL;

-- Backfill order T-Food lama (sebelum ada promo warung): total
-- sebelum diskon = total dibayar, diskon 0. Hanya baris yang belum
-- terisi, jadi aman dijalankan ulang dan tidak menimpa snapshot baru.
UPDATE tinulung_orders
   SET merchant_food_total_before_discount = merchant_food_total,
       merchant_discount_amount = 0
 WHERE merchant_food_total IS NOT NULL
   AND merchant_food_total_before_discount IS NULL;

COMMENT ON COLUMN tinulung_orders.merchant_promo_id IS
    'Promo warung yang dipakai order ini (Batch F Fase 2). NULL = tanpa promo / non-food. Riwayat nama/persen/diskon juga di fare_snapshot.food_order.merchant_promo, jadi snapshot tidak rusak walau promo diubah/dinonaktifkan/dihapus.';
COMMENT ON COLUMN tinulung_orders.merchant_discount_amount IS
    'Diskon warung (Rp) yang diberikan ke pelanggan, ditanggung warung. 0 = order T-Food tanpa promo, NULL = non-food. Statement fase 3 membaca diskon dari kolom ini.';
COMMENT ON COLUMN tinulung_orders.merchant_food_total_before_discount IS
    'Total harga menu SEBELUM diskon warung (Rp). merchant_food_total (037) tetap total DIBAYAR sesudah diskon dan dasar komisi; before = merchant_food_total + merchant_discount_amount. NULL = non-food.';
COMMENT ON COLUMN tinulung_orders.merchant_promo_quota_released_at IS
    'Waktu kuota promo order ini dikembalikan karena order batal sebelum selesai. NULL = kuota masih terpakai / tanpa promo. Penanda idempotensi pengembalian kuota (sekali saja).';

-- ============================================================================
-- Akhir migrasi 040
-- ============================================================================
