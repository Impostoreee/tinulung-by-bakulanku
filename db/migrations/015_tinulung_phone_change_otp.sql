-- 015 — Purpose OTP 'PHONE_CHANGE' untuk verifikasi ganti/tambah nomor HP
-- ----------------------------------------------------------------------------
-- Idempotent: aman dijalankan ulang.
--
-- Perluas CHECK purpose di tinulung_otp_codes dari ('LOGIN',
-- 'PASSWORD_RESET') menjadi ('LOGIN', 'PASSWORD_RESET', 'PHONE_CHANGE')
-- — kode verifikasi nomor HP baru saat ubah profil (PATCH /auth/me)
-- dibedakan dari kode login dan kode reset, supaya kode satu purpose
-- tidak bisa dipakai untuk purpose lain (pola yang sama seperti
-- migrasi 007). Constraint CHECK lama dihapus lewat DO block (namanya
-- dibuat otomatis Postgres, jadi dicari dari katalog, bukan ditebak).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.
-- Sampai migrasi ini jalan, kirim OTP ganti nomor HP gagal (CHECK
-- menolak 'PHONE_CHANGE') dan route menjawab 503 yang jujur
-- (OTP_PURPOSE_NOT_AVAILABLE).

-- ----------------------------------------------------------------------------
-- 1. Perluas CHECK purpose di tinulung_otp_codes
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  c record;
BEGIN
  -- Hapus semua CHECK constraint lama yang menyebut kolom purpose.
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'tinulung_otp_codes'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%purpose%'
  LOOP
    EXECUTE format('ALTER TABLE tinulung_otp_codes DROP CONSTRAINT %I', c.conname);
  END LOOP;
  -- Tambah CHECK baru (bila belum ada).
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'tinulung_otp_codes'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%PHONE_CHANGE%'
  ) THEN
    ALTER TABLE tinulung_otp_codes
      ADD CONSTRAINT tinulung_otp_codes_purpose_check
      CHECK (purpose IN ('LOGIN', 'PASSWORD_RESET', 'PHONE_CHANGE'));
  END IF;
END $$;

COMMENT ON COLUMN tinulung_otp_codes.purpose IS
  'LOGIN = masuk pakai OTP; PASSWORD_RESET = reset kata sandi; PHONE_CHANGE = verifikasi nomor HP baru saat ubah profil. Kode satu purpose tidak bisa dipakai untuk purpose lain.';
