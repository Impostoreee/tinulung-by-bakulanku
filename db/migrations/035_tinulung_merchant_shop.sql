-- 035 — T Merchant Batch B: kelola warung (11 Des 2026).
-- Pemilik warung kini mengelola outletnya sendiri dari portal
-- merchant: profil, jam operasional per hari, saklar buka/tutup,
-- tutup sementara, menu (deskripsi, foto, tersedia/habis, urutan),
-- dan rekening pencairan.
--
-- Syarat tampil ke pelanggan (ditegakkan di API, bukan di DB):
-- merchant APPROVED + aktif + checklist lengkap (foto outlet +
-- jam operasional + minimal satu menu aktif berfoto) + sedang buka
-- efektif (saklar is_open menyala, tidak tutup sementara, dan
-- berada di dalam jam operasional Asia/Jakarta). Merchant admin
-- lama (owner_user_id NULL) dikecualikan dari checklist
-- (grandfather) supaya warung lama tidak hilang dari katalog;
-- saklar is_open mereka TIDAK diubah migrasi ini (tetap seperti
-- sekarang — admin/pemilik yang menyalakan).
--
-- Format jam_operasional (jsonb):
--   {"1":{"buka":"08:00","tutup":"21:00"},...,"7":null}
-- Kunci hari ISO 1=Senin .. 7=Minggu; null/tidak ada = libur.
-- tutup < buka = melewati tengah malam (tutup besoknya);
-- buka == tutup = buka 24 jam hari itu. Logika lengkap di
-- app/lib/tinulung-merchant-hours.js.
--
-- Foto menu disimpan bytea (pola foto outlet migrasi 034), dibaca
-- lewat GET /api/tinulung/food/menus/[id]/photo: publik hanya bila
-- merchant-nya tampil ke pelanggan, selain itu pemilik/admin saja.
--
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS; backfill hanya
-- baris yang jam_operasional-nya masih NULL).
-- BELUM diterapkan ke VPS; terapkan dulu (sesudah 034) sebelum
-- deploy kode Batch B.
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

-- ----------------------------------------------------------------------------
-- 1. Menu: deskripsi, foto, tersedia (habis), urutan tampil
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_food_menus
    ADD COLUMN IF NOT EXISTS deskripsi text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS foto_url text,
    ADD COLUMN IF NOT EXISTS tersedia boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS urutan int NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Urutan tampil menu pelanggan: kategori, lalu urutan pilihan
-- pemilik, lalu nama (indeks lama 031 (merchant_id, aktif, nama)
-- tetap ada).
CREATE INDEX IF NOT EXISTS idx_tinulung_food_menus_tampil
    ON tinulung_food_menus (merchant_id, aktif, tersedia, kategori, urutan, nama);

-- updated_at otomatis (fungsi tinulung_set_updated_at dari migrasi 001).
DROP TRIGGER IF EXISTS trg_tinulung_food_menus_updated_at
    ON tinulung_food_menus;
CREATE TRIGGER trg_tinulung_food_menus_updated_at
    BEFORE UPDATE ON tinulung_food_menus
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Foto menu (bytea, pola tinulung_food_merchant_photo_files)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_food_menu_photo_files (
    menu_id         uuid PRIMARY KEY
        REFERENCES tinulung_food_menus (id) ON DELETE CASCADE,
    file_name       text NOT NULL,
    mime_type       text NOT NULL,
    file_size_bytes int NOT NULL CHECK (file_size_bytes >= 0),
    data            bytea NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_food_menu_photo_files IS
    'Isi file foto menu T-Food (bytea, JPG/PNG/WebP maks 5 MB). Dibaca lewat GET /api/tinulung/food/menus/[id]/photo: publik hanya bila merchant tampil ke pelanggan (APPROVED + aktif + checklist lengkap + buka efektif); selain itu hanya pemilik/admin. Satu foto per menu; unggah ulang menimpa.';

-- ----------------------------------------------------------------------------
-- 3. Merchant: jam operasional per hari + tutup sementara
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_food_merchants
    ADD COLUMN IF NOT EXISTS jam_operasional jsonb,
    ADD COLUMN IF NOT EXISTS tutup_sementara_sampai timestamptz,
    ADD COLUMN IF NOT EXISTS tutup_sementara_alasan text;

-- Backfill jadwal dari jam_buka/jam_tutup lama (teks bebas migrasi
-- 031) HANYA bila keduanya format HH:MM valid: semua hari sama.
-- Baris yang formatnya tidak valid dibiarkan NULL (pemilik/admin
-- mengisi jadwal baru dari portal; merchant admin lama tetap
-- tampil lewat saklar is_open — grandfather).
UPDATE tinulung_food_merchants
   SET jam_operasional = jsonb_build_object(
       '1', jsonb_build_object('buka', jam_buka, 'tutup', jam_tutup),
       '2', jsonb_build_object('buka', jam_buka, 'tutup', jam_tutup),
       '3', jsonb_build_object('buka', jam_buka, 'tutup', jam_tutup),
       '4', jsonb_build_object('buka', jam_buka, 'tutup', jam_tutup),
       '5', jsonb_build_object('buka', jam_buka, 'tutup', jam_tutup),
       '6', jsonb_build_object('buka', jam_buka, 'tutup', jam_tutup),
       '7', jsonb_build_object('buka', jam_buka, 'tutup', jam_tutup))
 WHERE jam_operasional IS NULL
   AND jam_buka ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
   AND jam_tutup ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$';

COMMENT ON COLUMN tinulung_food_merchants.jam_operasional IS
    'Jam operasional per hari (jsonb): {"1":{"buka":"08:00","tutup":"21:00"},...,"7":null}, kunci ISO 1=Senin..7=Minggu, null = libur, tutup < buka = lewat tengah malam, buka == tutup = 24 jam. Zona Asia/Jakarta; logika di app/lib/tinulung-merchant-hours.js.';
COMMENT ON COLUMN tinulung_food_merchants.tutup_sementara_sampai IS
    'Tutup sementara sampai waktu ini (mis. libur/cuti warung). Selama now() < nilai ini warung tidak tampil ke pelanggan walau saklar is_open menyala dan masuk jam operasional. NULL = tidak tutup sementara.';
COMMENT ON COLUMN tinulung_food_menus.tersedia IS
    'false = menu habis hari ini (tetap terlihat pemilik/admin, disembunyikan dari pelanggan dan tidak bisa dipesan). Beda dengan aktif=false (menu dinonaktifkan/dihapus dari katalog).';
COMMENT ON TABLE tinulung_food_menus IS
  'Menu per merchant T-Food. Harga = harga jual ke pelanggan; komisi merchant 10% dari harga makanan (keputusan Andrea 11 Des 2026, lihat tinulung_food_merchants.commission_percent). Batch B: deskripsi, foto_url, tersedia (habis), urutan tampil.';

-- ============================================================================
-- Akhir migrasi 035
-- ============================================================================
