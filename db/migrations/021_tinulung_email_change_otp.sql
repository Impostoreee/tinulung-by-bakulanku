-- 021 — Purpose OTP 'EMAIL_CHANGE' untuk verifikasi ganti email driver
-- ----------------------------------------------------------------------------
-- Idempotent: aman dijalankan ulang. Mengikuti pola migrasi 015.
--
-- Perluas CHECK purpose di tinulung_otp_codes dari ('LOGIN',
-- 'PASSWORD_RESET', 'PHONE_CHANGE') menjadi ('LOGIN', 'PASSWORD_RESET',
-- 'PHONE_CHANGE', 'EMAIL_CHANGE') — kode verifikasi ganti email driver.
-- Kode dikirim lewat WhatsApp ke nomor HP driver yang SEKARANG (membuktikan
-- pemilik akun menyetujui pergantian). Ini BUKAN bukti kepemilikan alamat
-- email baru — aplikasi belum punya pengiriman email (tidak ada helper
-- kirim email di repo Tinulung).
--
-- Sampai migrasi ini jalan, kirim OTP ganti email gagal (CHECK menolak
-- 'EMAIL_CHANGE') dan route menjawab 503 yang jujur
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
       AND pg_get_constraintdef(oid) ILIKE '%EMAIL_CHANGE%'
  ) THEN
    ALTER TABLE tinulung_otp_codes
      ADD CONSTRAINT tinulung_otp_codes_purpose_check
      CHECK (purpose IN ('LOGIN', 'PASSWORD_RESET', 'PHONE_CHANGE', 'EMAIL_CHANGE'));
  END IF;
END $$;

COMMENT ON COLUMN tinulung_otp_codes.purpose IS
  'LOGIN = masuk pakai OTP; PASSWORD_RESET = reset kata sandi; PHONE_CHANGE = verifikasi nomor HP baru saat ubah profil; EMAIL_CHANGE = verifikasi ganti email driver (kode dikirim ke nomor HP sekarang). Kode satu purpose tidak bisa dipakai untuk purpose lain.';
