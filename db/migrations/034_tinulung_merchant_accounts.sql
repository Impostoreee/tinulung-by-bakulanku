-- 034 — T Merchant Batch A: akun merchant + portal merchant (11 Des 2026).
-- Keputusan Andrea 11 Des 2026:
--   * Portal merchant di subdomain merchant.tinulung.web.id (middleware
--     memetakan /X -> /merchant/X, pola portal driver).
--   * Verifikasi merchant MANUAL oleh admin: pendaftar baru berstatus
--     PENDING dan TIDAK tampil ke pelanggan sampai admin menyetujui
--     (APPROVED). Status lain: REJECTED (ditolak, alasan di
--     rejection_reason) dan SUSPENDED (dinonaktifkan admin).
--   * KOMISI MERCHANT = 10% dari harga makanan (menggantikan catatan
--     migrasi 031 "komisi 0 — belum diputuskan"). Persen per merchant
--     di kolom commission_percent, bawaan 10. Komisi TIDAK PERNAH
--     ditampilkan ke pelanggan (serialisasi publik tidak memuatnya).
-- Peran baru MERCHANT di tinulung_users + tinulung_sessions: satu
-- nomor HP / email = satu akun untuk peran apa pun (indeks unik
-- migrasi 002 tetap berlaku); satu akun pemilik bisa punya lebih dari
-- satu outlet (owner_user_id di tinulung_food_merchants).
-- Merchant lama buatan admin (owner_user_id NULL) dianggap sudah
-- terverifikasi: status di-backfill APPROVED. Pendaftar baru dari API
-- pendaftaran eksplisit PENDING (default kolom juga PENDING).
-- Foto outlet disimpan sebagai bytea (pola foto bukti order migrasi
-- 018), dibaca lewat GET /api/tinulung/food/merchants/[id]/photo:
-- publik hanya bila APPROVED + aktif, selain itu pemilik/admin saja.
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS / DROP CONSTRAINT
-- IF EXISTS / backfill hanya baris NULL).
-- BELUM diterapkan ke VPS; terapkan dulu sebelum deploy kode Batch A.
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

-- ----------------------------------------------------------------------------
-- 1. Peran MERCHANT: perluas CHECK role di users + sessions (migrasi 002)
-- ----------------------------------------------------------------------------
-- Nama constraint bawaan Postgres untuk CHECK inline kolom role.
ALTER TABLE tinulung_users
    DROP CONSTRAINT IF EXISTS tinulung_users_role_check;
ALTER TABLE tinulung_users
    ADD CONSTRAINT tinulung_users_role_check
    CHECK (role IN ('CUSTOMER', 'DRIVER', 'ADMIN', 'MERCHANT'));

ALTER TABLE tinulung_sessions
    DROP CONSTRAINT IF EXISTS tinulung_sessions_role_check;
ALTER TABLE tinulung_sessions
    ADD CONSTRAINT tinulung_sessions_role_check
    CHECK (role IN ('CUSTOMER', 'DRIVER', 'ADMIN', 'MERCHANT'));

-- ----------------------------------------------------------------------------
-- 2. Kolom baru tinulung_food_merchants (migrasi 031)
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_food_merchants
    ADD COLUMN IF NOT EXISTS owner_user_id uuid
        REFERENCES tinulung_users (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS foto_url text,
    ADD COLUMN IF NOT EXISTS latitude double precision,
    ADD COLUMN IF NOT EXISTS longitude double precision,
    ADD COLUMN IF NOT EXISTS telepon text,
    ADD COLUMN IF NOT EXISTS bank_name text,
    ADD COLUMN IF NOT EXISTS account_number text,
    ADD COLUMN IF NOT EXISTS account_holder text,
    ADD COLUMN IF NOT EXISTS is_open boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS commission_percent numeric NOT NULL DEFAULT 10
        CHECK (commission_percent >= 0 AND commission_percent <= 100),
    ADD COLUMN IF NOT EXISTS rejection_reason text,
    ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Status verifikasi: tambah TANPA default dulu supaya baris lama
-- (buatan admin, owner NULL) bisa di-backfill APPROVED; sesudah itu
-- default PENDING untuk pendaftar baru + NOT NULL + CHECK. Dijalankan
-- ulang aman: backfill hanya menyentuh baris yang masih NULL.
ALTER TABLE tinulung_food_merchants
    ADD COLUMN IF NOT EXISTS status text;
UPDATE tinulung_food_merchants
   SET status = 'APPROVED'
 WHERE status IS NULL;
ALTER TABLE tinulung_food_merchants
    ALTER COLUMN status SET DEFAULT 'PENDING',
    ALTER COLUMN status SET NOT NULL;
ALTER TABLE tinulung_food_merchants
    DROP CONSTRAINT IF EXISTS tinulung_food_merchants_status_check;
ALTER TABLE tinulung_food_merchants
    ADD CONSTRAINT tinulung_food_merchants_status_check
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'));

CREATE INDEX IF NOT EXISTS idx_tinulung_food_merchants_owner
    ON tinulung_food_merchants (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_tinulung_food_merchants_status
    ON tinulung_food_merchants (status, aktif);

-- updated_at otomatis (fungsi tinulung_set_updated_at dari migrasi 001).
DROP TRIGGER IF EXISTS trg_tinulung_food_merchants_updated_at
    ON tinulung_food_merchants;
CREATE TRIGGER trg_tinulung_food_merchants_updated_at
    BEFORE UPDATE ON tinulung_food_merchants
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Foto outlet merchant (bytea, pola tinulung_order_photo_files)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_food_merchant_photo_files (
    merchant_id     uuid PRIMARY KEY
        REFERENCES tinulung_food_merchants (id) ON DELETE CASCADE,
    file_name       text NOT NULL,
    mime_type       text NOT NULL,
    file_size_bytes int NOT NULL CHECK (file_size_bytes >= 0),
    data            bytea NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_food_merchant_photo_files IS
    'Isi file foto outlet merchant T-Food (bytea, JPG/PNG/WebP maks 5 MB). Dibaca lewat GET /api/tinulung/food/merchants/[id]/photo: publik hanya bila merchant APPROVED + aktif; selain itu hanya pemilik/admin. Satu foto per merchant; unggah ulang menimpa.';

COMMENT ON TABLE tinulung_food_merchants IS
  'Merchant T-Food (warung/resto/kafe). KOMISI MERCHANT = 10% dari harga makanan (keputusan Andrea 11 Des 2026; commission_percent per merchant, bawaan 10) — tidak ditampilkan ke pelanggan. Pendaftar portal merchant berstatus PENDING sampai disetujui admin (APPROVED); merchant lama buatan admin (owner_user_id NULL) = APPROVED.';
COMMENT ON TABLE tinulung_food_menus IS
  'Menu per merchant T-Food. Harga = harga jual ke pelanggan; komisi merchant 10% dari harga makanan (keputusan Andrea 11 Des 2026, lihat tinulung_food_merchants.commission_percent).';
COMMENT ON COLUMN tinulung_food_merchants.owner_user_id IS
    'Akun pemilik (tinulung_users role MERCHANT). NULL = merchant buatan admin tanpa akun portal. Satu pemilik bisa punya banyak outlet.';
COMMENT ON COLUMN tinulung_food_merchants.account_number IS
    'Nomor rekening pencairan merchant. HANYA ditampilkan penuh ke admin; pemilik melihat versi tersamar (****1234).';

-- ============================================================================
-- Akhir migrasi 034
-- ============================================================================
