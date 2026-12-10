-- 016 — Tabel pemakaian voucher (tinulung_promo_redemptions)
-- ----------------------------------------------------------------------------
-- Idempotent: aman dijalankan ulang.
--
-- Mencatat SETIAP pemakaian voucher yang berhasil dibuat ordernya,
-- supaya batas pemakaian di S&K voucher bisa ditegakkan server
-- (bukan sekadar tampilan):
--   * "Diskon Rp5.000" (diskon-5000): maks. 1x per pelanggan per hari.
--   * "Diskon 50% pengguna baru" (diskon-50-pengguna-baru): 1x per
--     pelanggan selamanya (ditambah syarat pengguna baru = belum
--     pernah menyelesaikan satu pun order, dicek dari tinulung_orders).
--
-- Satu baris = satu order yang memakai satu voucher. order_id UNIQUE
-- supaya order yang sama tidak pernah mencatat pemakaian dua kali
-- (idempotency); pencatatan dilakukan DALAM transaksi yang sama
-- dengan pembuatan order (app/api/tinulung/orders/route.js) — order
-- gagal dibuat = pemakaian tidak tercatat, order berhasil = pasti
-- tercatat. Balapan dua order bersamaan dicegah dengan kunci baris
-- user (SELECT ... FOR UPDATE) di route yang sama.
--
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.
-- Sampai migrasi ini jalan, endpoint validate (/api/tinulung/promos/
-- validate) dan order yang memakai promo_id menjawab 503 yang jujur
-- (PROMO_NOT_AVAILABLE, "Voucher belum tersedia."); order TANPA
-- voucher tetap jalan normal seperti sebelumnya.

-- ----------------------------------------------------------------------------
-- 1. Tabel pemakaian voucher
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'tinulung_promo_redemptions'
  ) THEN
    CREATE TABLE tinulung_promo_redemptions (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id          uuid NOT NULL REFERENCES tinulung_users (id) ON DELETE CASCADE,
      promo_id         text NOT NULL,
      order_id         uuid NOT NULL UNIQUE REFERENCES tinulung_orders (id) ON DELETE CASCADE,
      discount_amount  int NOT NULL CHECK (discount_amount >= 0),
      created_at       timestamptz NOT NULL DEFAULT now()
    );
    COMMENT ON TABLE tinulung_promo_redemptions IS
      'Pemakaian voucher Tinulung per order (migrasi 016). Satu baris = satu order memakai satu voucher; order_id UNIQUE = idempotency. promo_id adalah id konstanta di app/lib/promos.js (diskon-5000 / diskon-50-pengguna-baru), BUKAN foreign key ke tabel promo — voucher didefinisikan di kode.';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Indeks pemakaian per pelanggan (untuk cek batas harian/selamanya)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_tinulung_promo_redemptions_user_promo
  ON tinulung_promo_redemptions (user_id, promo_id, created_at DESC);
