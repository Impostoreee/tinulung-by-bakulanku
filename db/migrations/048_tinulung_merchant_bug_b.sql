-- 048 — T Merchant perbaikan bug jalur B (12 Des 2026).
--   1. Undangan staf PENDING (bug 5): pemilik mengundang nomor HP
--      tanpa membuat akun/memberi akses; akses aktif hanya setelah
--      pemilik nomor menerima undangan lewat OTP WhatsApp
--      (POST /api/tinulung/merchants/staff-invitations/accept).
--      Akun MERCHANT baru dibuat saat penerimaan itu, dengan nama
--      dari penerima sendiri.
--   2. reviewed_by di tinulung_food_merchants (bug 13): admin
--      peninjau terakhir dicatat bersama reviewed_at.
--   3. FK payout -> merchant menjadi ON DELETE RESTRICT (bug 6):
--      merchant dengan riwayat payout tidak bisa dihapus (route
--      admin juga menolak lebih dulu dengan 409 + alasan; ini
--      pengaman terakhir di level DB supaya payout beruang tidak
--      pernah ikut terhapus CASCADE).
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS / cek katalog
-- sebelum mengganti FK).
-- BELUM diterapkan ke VPS; terapkan dulu sebelum deploy kode jalur
-- B (undangan staf + reviewed_by + hapus merchant memerlukannya).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

-- ----------------------------------------------------------------------------
-- 1. Undangan staf pending
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_merchant_staff_invitations (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id  uuid NOT NULL
        REFERENCES tinulung_food_merchants (id) ON DELETE CASCADE,
    -- Nomor tujuan undangan (E.164 ternormalisasi). Bukan FK user:
    -- nomor boleh belum punya akun; akun dibuat saat penerimaan.
    phone        text NOT NULL,
    role         text NOT NULL
        CHECK (role IN ('MANAGER', 'STAFF')),
    status       text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'ACCEPTED', 'REVOKED')),
    invited_by   uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    accepted_by  uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    accepted_at  timestamptz,
    revoked_by   uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    revoked_at   timestamptz,
    expires_at   timestamptz NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CHECK (status <> 'ACCEPTED' OR accepted_at IS NOT NULL),
    CHECK (status <> 'REVOKED' OR revoked_at IS NOT NULL)
);

-- Satu undangan pending per nomor per outlet; undangan ulang
-- memperbarui baris ini (peran + masa berlaku), bukan baris dobel.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_merchant_staff_invites_one_pending
    ON tinulung_merchant_staff_invitations (merchant_id, phone)
    WHERE status = 'PENDING';
-- Penerimaan undangan: cari pending per nomor.
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_staff_invites_phone_pending
    ON tinulung_merchant_staff_invitations (phone, status, expires_at);
-- Daftar + batas undangan per outlet.
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_staff_invites_merchant
    ON tinulung_merchant_staff_invitations (merchant_id, status, created_at);

DROP TRIGGER IF EXISTS trg_tinulung_merchant_staff_invitations_updated_at
    ON tinulung_merchant_staff_invitations;
CREATE TRIGGER trg_tinulung_merchant_staff_invitations_updated_at
    BEFORE UPDATE ON tinulung_merchant_staff_invitations
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

COMMENT ON TABLE tinulung_merchant_staff_invitations IS
    'Undangan staf merchant PENDING (bug 5): pemilik mengundang nomor HP tanpa membuat akun/memberi akses. Akses tinulung_merchant_staff baru dibuat setelah pemilik nomor menerima undangan lewat OTP WhatsApp; akun MERCHANT baru dibuat saat penerimaan dengan nama dari penerima. Respons undang seragam anti-enumerasi. Batas 20 pending + 20 dibuat/24 jam per outlet, kedaluwarsa 7 hari.';
COMMENT ON COLUMN tinulung_merchant_staff_invitations.phone IS
    'Nomor HP tujuan undangan (E.164). Bukan FK: nomor boleh belum punya akun.';
COMMENT ON COLUMN tinulung_merchant_staff_invitations.expires_at IS
    'Undangan pending lewat waktu ini tidak bisa diterima lagi.';

-- ----------------------------------------------------------------------------
-- 2. Admin peninjau terakhir merchant
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_food_merchants
    ADD COLUMN IF NOT EXISTS reviewed_by uuid
        REFERENCES tinulung_users (id) ON DELETE SET NULL;

COMMENT ON COLUMN tinulung_food_merchants.reviewed_by IS
    'Admin (tinulung_users) yang terakhir meninjau merchant ini (setujui/tolak/tangguhkan), bersama reviewed_at. Hanya tampil ke admin.';

-- ----------------------------------------------------------------------------
-- 3. Payout tidak ikut terhapus bersama merchant
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    fk_name text;
BEGIN
    SELECT con.conname INTO fk_name
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_class frel ON frel.oid = con.confrelid
     WHERE rel.relname = 'tinulung_merchant_payouts'
       AND frel.relname = 'tinulung_food_merchants'
       AND con.contype = 'f'
       AND con.confdeltype <> 'r'  -- belum RESTRICT
     LIMIT 1;
    IF fk_name IS NOT NULL THEN
        EXECUTE format(
            'ALTER TABLE tinulung_merchant_payouts DROP CONSTRAINT %I',
            fk_name
        );
        ALTER TABLE tinulung_merchant_payouts
            ADD CONSTRAINT tinulung_merchant_payouts_merchant_id_fkey
            FOREIGN KEY (merchant_id)
            REFERENCES tinulung_food_merchants (id) ON DELETE RESTRICT;
    END IF;
END $$;

-- ============================================================================
-- Akhir migrasi 048
-- ============================================================================
