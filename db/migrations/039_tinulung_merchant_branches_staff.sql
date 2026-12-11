-- 039 — T Merchant Batch F Fase 1: cabang + peran staf (11 Des 2026).
-- Fondasi multi-outlet & tim warung:
--   * Cabang = baris tinulung_food_merchants baru dengan owner_user_id
--     yang sama seperti outlet utama. Kolom parent_merchant_id
--     menunjuk outlet utama/induk tempat cabang dibuat (NULL untuk
--     outlet utama dan merchant lama). Cabang tetap punya menu, jam,
--     saldo (MERCHANT_PAYABLE:<merchant_id>), dan pencairan sendiri
--     karena semuanya sudah per merchant_id; cabang baru berstatus
--     PENDING dan masuk antrean verifikasi admin yang sama.
--   * Staf per outlet di tinulung_merchant_staff: akun MERCHANT
--     (tinulung_users) diberi peran MANAGER atau STAFF untuk SATU
--     outlet. Pemilik tidak punya baris di sini — peran OWNER
--     diturunkan dari tinulung_food_merchants.owner_user_id.
--     Urutan hak: STAFF < MANAGER < OWNER (ditegakkan server di
--     app/lib/tinulung-merchant-access.js, dicek ke tabel ini pada
--     SETIAP request sehingga pencabutan berlaku seketika).
--     Satu nomor HP/email tetap satu akun satu peran: nomor pelanggan/
--     driver tidak bisa diundang jadi staf (409 di API).
--   * status ACTIVE/REVOKED: pencabutan tidak menghapus baris
--     (riwayat siapa mengundang/mencabut kapan tetap ada); indeks
--     unik parsial menjamin paling banyak satu akses AKTIF per
--     (merchant_id, user_id), undangan ulang sesudah dicabut membuat
--     baris aktif baru.
-- Fase ini TIDAK membuat tabel promo/ulasan merchant (menyusul
-- migrasi 040+).
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS / DROP CONSTRAINT
-- IF EXISTS / DROP TRIGGER IF EXISTS).
-- BELUM diterapkan ke VPS; terapkan dulu (sesudah 034-038) sebelum
-- deploy kode Batch F Fase 1.
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

-- ----------------------------------------------------------------------------
-- 1. Cabang: parent_merchant_id di tinulung_food_merchants
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_food_merchants
    ADD COLUMN IF NOT EXISTS parent_merchant_id uuid
        REFERENCES tinulung_food_merchants (id) ON DELETE SET NULL;

ALTER TABLE tinulung_food_merchants
    DROP CONSTRAINT IF EXISTS tinulung_food_merchants_parent_not_self_check;
ALTER TABLE tinulung_food_merchants
    ADD CONSTRAINT tinulung_food_merchants_parent_not_self_check
    CHECK (parent_merchant_id IS NULL OR parent_merchant_id <> id);

CREATE INDEX IF NOT EXISTS idx_tinulung_food_merchants_parent
    ON tinulung_food_merchants (parent_merchant_id)
    WHERE parent_merchant_id IS NOT NULL;

COMMENT ON COLUMN tinulung_food_merchants.parent_merchant_id IS
    'Outlet induk/utama tempat cabang ini dibuat (Batch F). NULL = outlet utama atau merchant lama. Cabang = baris merchant sendiri dengan owner_user_id sama, status awal PENDING, menu/jam/saldo/pencairan sendiri per merchant_id.';

-- ----------------------------------------------------------------------------
-- 2. Akses staf per outlet
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_merchant_staff (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id uuid NOT NULL
        REFERENCES tinulung_food_merchants (id) ON DELETE CASCADE,
    user_id     uuid NOT NULL
        REFERENCES tinulung_users (id) ON DELETE CASCADE,
    role        text NOT NULL
        CHECK (role IN ('MANAGER', 'STAFF')),
    status      text NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'REVOKED')),
    invited_by  uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    revoked_by  uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    revoked_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (status <> 'REVOKED' OR revoked_at IS NOT NULL)
);

-- Satu akses aktif per orang per outlet; baris REVOKED lama tidak
-- menghalangi undangan ulang.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_merchant_staff_one_active
    ON tinulung_merchant_staff (merchant_id, user_id)
    WHERE status = 'ACTIVE';
-- Outlet yang bisa diakses satu user (resolve akses tiap request).
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_staff_user_active
    ON tinulung_merchant_staff (user_id, status, merchant_id);
-- Daftar staf satu outlet (portal pemilik).
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_staff_merchant
    ON tinulung_merchant_staff (merchant_id, status, created_at);

DROP TRIGGER IF EXISTS trg_tinulung_merchant_staff_updated_at
    ON tinulung_merchant_staff;
CREATE TRIGGER trg_tinulung_merchant_staff_updated_at
    BEFORE UPDATE ON tinulung_merchant_staff
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

COMMENT ON TABLE tinulung_merchant_staff IS
    'Akses staf per outlet T-Food (Batch F Fase 1): akun MERCHANT berperan MANAGER/STAFF di satu merchant_id. OWNER tidak ada di sini (dari tinulung_food_merchants.owner_user_id). Hak STAFF < MANAGER < OWNER ditegakkan app/lib/tinulung-merchant-access.js pada setiap request; status REVOKED = dicabut dan langsung tidak berlaku, baris dipertahankan sebagai riwayat.';
COMMENT ON COLUMN tinulung_merchant_staff.role IS
    'MANAGER = menu/jam/profil non-rekening/promo/balas ulasan/laporan; STAFF = order, saklar buka/tutup, menu tersedia/habis. Saldo/pencairan/rekening/cabang/kelola staf khusus OWNER.';
COMMENT ON COLUMN tinulung_merchant_staff.invited_by IS
    'Pemilik (tinulung_users) yang mengundang staf ini.';
COMMENT ON COLUMN tinulung_merchant_staff.revoked_at IS
    'Waktu akses dicabut pemilik (status REVOKED). Wajib terisi untuk baris REVOKED.';

-- ============================================================================
-- Akhir migrasi 039
-- ============================================================================
