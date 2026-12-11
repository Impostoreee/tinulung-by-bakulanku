-- 023 — Purpose OTP 'REGISTRATION' untuk verifikasi nomor HP saat pendaftaran driver
-- ----------------------------------------------------------------------------
-- Idempotent: aman dijalankan ulang. Mengikuti pola migrasi 015/021.
--
-- Perluas CHECK purpose di tinulung_otp_codes dari ('LOGIN',
-- 'PASSWORD_RESET', 'PHONE_CHANGE', 'EMAIL_CHANGE') menjadi
-- ('LOGIN', 'PASSWORD_RESET', 'PHONE_CHANGE', 'EMAIL_CHANGE',
-- 'REGISTRATION') — kode verifikasi kepemilikan nomor HP saat
-- pendaftaran driver (11 Des 2026, Andrea: verifikasi OTP saat
-- pendaftaran). Tanpa verifikasi ini, orang asing bisa mendaftar
-- memakai nomor HP orang lain + mengatur kata sandi, dan kata sandi
-- itu menjadi aktif begitu korban kemudian login OTP (saat itu
-- phone_verified menjadi true).
--
-- Alur: /daftar meminta kode REGISTRATION ke nomor yang dimasukkan
-- -> verifikasi kode -> baru POST /drivers membuat akun + kata sandi.
-- POST /drivers menolak bila tidak ada kode REGISTRATION yang sudah
-- terverifikasi untuk nomor itu dalam 10 menit terakhir. Kode satu
-- purpose tidak bisa dipakai untuk purpose lain.
--
-- Sampai migrasi ini jalan, kirim OTP pendaftaran gagal (CHECK menolak
-- 'REGISTRATION') dan route menjawab 503 yang jujur
-- (OTP_PURPOSE_NOT_AVAILABLE).
--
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
       AND pg_get_constraintdef(oid) ILIKE '%REGISTRATION%'
  ) THEN
    ALTER TABLE tinulung_otp_codes
      ADD CONSTRAINT tinulung_otp_codes_purpose_check
      CHECK (purpose IN ('LOGIN', 'PASSWORD_RESET', 'PHONE_CHANGE', 'EMAIL_CHANGE', 'REGISTRATION'));
  END IF;
END $$;

COMMENT ON COLUMN tinulung_otp_codes.purpose IS
  'LOGIN = masuk pakai OTP; PASSWORD_RESET = reset kata sandi; PHONE_CHANGE = verifikasi nomor HP baru saat ubah profil; EMAIL_CHANGE = verifikasi ganti email driver (kode dikirim ke nomor HP sekarang); REGISTRATION = verifikasi kepemilikan nomor HP saat pendaftaran driver (wajib sebelum akun + kata sandi dibuat). Kode satu purpose tidak bisa dipakai untuk purpose lain.';
