-- 030 — Kode reset kata sandi pelanggan via email (11 Des 2026).
-- Jalur kedua reset kata sandi selain OTP WhatsApp (migrasi 007):
-- pelanggan CUSTOMER dengan email + password_hash meminta kode 6 digit
-- ke emailnya, memverifikasi kode, lalu memakai route confirm yang
-- sudah ada (POST /api/tinulung/auth/password-reset/confirm).
-- Tabel ini TERPISAH dari tinulung_email_codes (migrasi 024) karena
-- tabel itu khusus driver (driver_id FK, purpose hanya EMAIL_VERIFY).
-- Kode disimpan sebagai hash SHA-256 (bukan plaintext), berlaku 15
-- menit, maks 5 percobaan per kode, maks 5 permintaan/jam per akun,
-- cooldown 60 detik (pola yang sama dengan verifikasi email driver).
-- BELUM diterapkan ke VPS; terapkan dulu sebelum deploy kode reset
-- via email (pola migrasi 019: terapkan, baru push/deploy).
CREATE TABLE IF NOT EXISTS tinulung_customer_email_codes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES tinulung_users (id) ON DELETE CASCADE,
    email       text NOT NULL,
    code_hash   text NOT NULL,
    purpose     text NOT NULL DEFAULT 'PASSWORD_RESET'
        CHECK (purpose IN ('PASSWORD_RESET')),
    attempts    int NOT NULL DEFAULT 0,
    verified_at timestamptz,
    expires_at  timestamptz NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tinulung_customer_email_codes_user
    ON tinulung_customer_email_codes (user_id, created_at DESC);

COMMENT ON TABLE tinulung_customer_email_codes IS
  'Kode 6 digit reset kata sandi pelanggan via email (hash SHA-256, 15 menit). Dipakai alur /masuk -> Lupa kata sandi -> via Email; verifikasi menerbitkan reset_token yang sama seperti jalur OTP WhatsApp.';
