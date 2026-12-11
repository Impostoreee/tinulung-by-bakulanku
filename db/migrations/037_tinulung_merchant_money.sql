-- 037 — T Merchant Batch D: uang merchant T-Food (11 Des 2026).
-- Komisi merchant 10% dari total harga makanan (keputusan Andrea
-- 11 Des 2026; tinulung_food_merchants.commission_percent per merchant,
-- bawaan 10, migrasi 034) mulai benar-benar diterapkan di settle
-- COMPLETED (settleOrderPayment, app/lib/tinulung-helpers.js +
-- app/lib/tinulung-merchant-money.js):
--   Saldo: tahan PLATFORM_HOLD dilepas -> kredit DRIVER_PAYABLE
--     (bagian ongkir), kredit MERCHANT_PAYABLE:<merchant_id> (bersih
--     makanan), kredit PLATFORM komisi merchant (ref_type
--     MERCHANT_COMMISSION) + komisi ongkir + biaya jasa.
--   Tunai: merchant TIDAK dikredit (driver menalangi bersih makanan
--     ke warung); DRIVER_PAYABLE didebit total potongan (komisi
--     merchant + komisi ongkir + jasa), PLATFORM dikredit komponen
--     yang sama. Saldo driver boleh minus (utang komisi).
--   QRIS: belum ada kredit merchant/driver (invoice belum live,
--     tidak ada tahan) — tidak dicatat apa pun sampai QRIS live.
-- Voucher ongkir ditanggung Tinulung; dasar komisi merchant tetap
-- total makanan penuh.
--
-- Kolom snapshot di bawah ditulis orders route saat order T-Food
-- dibuat (dari commission_percent merchant SAAT ITU), supaya perubahan
-- persen merchant sesudahnya tidak mengubah hak order berjalan.
-- NULL untuk order non-food. Angka yang sama juga disimpan di
-- fare_snapshot.food_order (commission_percent/commission_amount/
-- net_amount) untuk audit; serialisasi publik ke pelanggan TIDAK
-- mengirim komisi/bersih (serializeOrder hanya merchant_nama/items/
-- total/note).
--
-- Backfill order T-Food lama (merchant_food_total masih NULL):
-- total makanan dari fare_snapshot.food_order.total, persen dari
-- commission_percent merchant saat ini (bawaan 10 bila merchant sudah
-- terhapus / tidak ketemu), komisi = ROUND(total * persen / 100)
-- (sama dengan Math.round di app/lib/tinulung-merchant-money.js untuk
-- nilai positif), bersih = total - komisi. Backfill TIDAK membuat
-- entri ledger untuk order lama yang sudah COMPLETED — settle lama
-- sudah terlanjur membagi uang makanan ke PLATFORM; koreksi retroaktif
-- butuh keputusan Andrea terpisah.
--
-- Indeks ledger per akun sudah ada sejak migrasi 001
-- (idx_tinulung_ledger_entries_account) + 004 (account, created_at)
-- dan (account, ref_type, created_at) — akun MERCHANT_PAYABLE:<id>
-- ikut terindeks, tidak perlu indeks baru.
--
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS / DROP CONSTRAINT
-- IF EXISTS / backfill hanya baris merchant_food_total NULL).
-- BELUM diterapkan ke VPS; terapkan dulu (sesudah 034+035+036)
-- sebelum deploy kode Batch D (orders route menulis kolom ini).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

-- ----------------------------------------------------------------------------
-- 1. Kolom snapshot uang merchant di tinulung_orders
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_orders
    ADD COLUMN IF NOT EXISTS merchant_food_total int,
    ADD COLUMN IF NOT EXISTS merchant_commission_percent numeric,
    ADD COLUMN IF NOT EXISTS merchant_commission_amount int,
    ADD COLUMN IF NOT EXISTS merchant_net_amount int;

ALTER TABLE tinulung_orders
    DROP CONSTRAINT IF EXISTS tinulung_orders_merchant_money_check;
ALTER TABLE tinulung_orders
    ADD CONSTRAINT tinulung_orders_merchant_money_check
    CHECK (
        (merchant_food_total IS NULL OR merchant_food_total >= 0)
        AND (merchant_commission_percent IS NULL
             OR (merchant_commission_percent >= 0
                 AND merchant_commission_percent <= 100))
        AND (merchant_commission_amount IS NULL
             OR merchant_commission_amount >= 0)
        AND (merchant_net_amount IS NULL OR merchant_net_amount >= 0)
    );

-- ----------------------------------------------------------------------------
-- 2. Backfill order T-Food lama dari fare_snapshot.food_order.total
-- ----------------------------------------------------------------------------
UPDATE tinulung_orders o
   SET merchant_food_total = sub.food_total,
       merchant_commission_percent = sub.pct,
       merchant_commission_amount = ROUND(sub.food_total * sub.pct / 100)::int,
       merchant_net_amount = sub.food_total - ROUND(sub.food_total * sub.pct / 100)::int
  FROM (
        SELECT o2.id,
               (o2.fare_snapshot -> 'food_order' ->> 'total')::int AS food_total,
               COALESCE(m.commission_percent, 10) AS pct
          FROM tinulung_orders o2
          LEFT JOIN tinulung_food_merchants m ON m.id = o2.merchant_id
         WHERE o2.merchant_food_total IS NULL
           AND o2.fare_snapshot ? 'food_order'
           AND o2.fare_snapshot -> 'food_order' IS NOT NULL
           AND o2.fare_snapshot -> 'food_order' <> 'null'::jsonb
           AND (o2.fare_snapshot -> 'food_order' ->> 'total') ~ '^[0-9]+$'
       ) sub
 WHERE o.id = sub.id;

COMMENT ON COLUMN tinulung_orders.merchant_food_total IS
    'Total harga makanan T-Food (Rp) saat order dibuat (Batch D). NULL = non-food. Dasar komisi merchant; voucher ongkir tidak mengubahnya.';
COMMENT ON COLUMN tinulung_orders.merchant_commission_percent IS
    'Persen komisi merchant saat order dibuat (snapshot dari tinulung_food_merchants.commission_percent, bawaan 10). Tidak pernah ditampilkan ke pelanggan.';
COMMENT ON COLUMN tinulung_orders.merchant_commission_amount IS
    'Komisi merchant (Rp) = ROUND(merchant_food_total * merchant_commission_percent / 100). Dikredit ke PLATFORM (ref_type MERCHANT_COMMISSION) saat COMPLETED.';
COMMENT ON COLUMN tinulung_orders.merchant_net_amount IS
    'Hak bersih merchant (Rp) = merchant_food_total - merchant_commission_amount. Saldo: dikredit ke MERCHANT_PAYABLE:<merchant_id> saat COMPLETED. Tunai: ditalangi driver di warung, tidak dikredit.';

-- ============================================================================
-- Akhir migrasi 037
-- ============================================================================
