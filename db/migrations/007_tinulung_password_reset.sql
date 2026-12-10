-- 007 — Alur reset kata sandi via OTP WhatsApp + token reset sekali pakai
-- ----------------------------------------------------------------------------
-- Idempotent: aman dijalankan ulang.
--
-- 1. purpose di tinulung_otp_codes diperluas dari ('LOGIN') menjadi
--    ('LOGIN', 'PASSWORD_RESET') — OTP reset dibedakan dari OTP login
--    supaya kode login tidak bisa dipakai untuk reset (dan sebaliknya).
--    Constraint CHECK lama dihapus lewat DO block (namanya dibuat otomatis
--    Postgres saat migrasi 002, jadi dicari dari katalog, bukan ditebak).
-- 2. Tabel baru tinulung_password_reset_tokens — token reset acak 32 byte,
--    yang disimpan hanya HASH SHA-256-nya (token mentah tidak pernah
--    tersimpan di DB / log / respons selain sekali saat diterbitkan ke
--    pemilik nomor yang sudah lolos OTP). Kedaluwarsa 15 menit, sekali
--    pakai (used_at), dan dipakai untuk mengganti kata sandi tanpa sesi.
--
-- Alur lengkap (lihat app/lib/tinulung-password-reset.js):
--   POST /auth/password-reset/request  { identifier }  -> OTP WhatsApp
--   POST /auth/password-reset/verify   { identifier, code } -> reset_token
--   POST /auth/password-reset/confirm  { reset_token, password, password_confirm }
-- Respons request SAMA untuk akun ada/tidak ada (anti-enumerasi).
-- Setelah kata sandi diganti, SEMUA sesi akun itu dicabut (login ulang di
-- semua perangkat). Kata sandi baru disimpan scrypt seperti saat daftar
-- (app/lib/tinulung-auth.js hashPassword).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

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
       AND pg_get_constraintdef(oid) ILIKE '%PASSWORD_RESET%'
  ) THEN
    ALTER TABLE tinulung_otp_codes
      ADD CONSTRAINT tinulung_otp_codes_purpose_check
      CHECK (purpose IN ('LOGIN', 'PASSWORD_RESET'));
  END IF;
END $$;

COMMENT ON COLUMN tinulung_otp_codes.purpose IS
  'LOGIN = masuk pakai OTP; PASSWORD_RESET = reset kata sandi. Kode satu purpose tidak bisa dipakai untuk purpose lain.';

-- ----------------------------------------------------------------------------
-- 2. Tabel token reset kata sandi (sekali pakai, 15 menit)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_password_reset_tokens (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES tinulung_users (id) ON DELETE CASCADE,
    token_hash  text NOT NULL UNIQUE,
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_password_reset_tokens IS
  'Token reset kata sandi. Hanya HASH SHA-256 token yang disimpan; token mentah hanya diberikan sekali ke pemilik nomor yang sudah lolos verifikasi OTP. Kedaluwarsa 15 menit, sekali pakai (used_at). Dipakai ulang / kedaluwarsa -> ditolak.';
CREATE INDEX IF NOT EXISTS idx_tinulung_password_reset_tokens_user
    ON tinulung_password_reset_tokens (user_id, created_at DESC);
