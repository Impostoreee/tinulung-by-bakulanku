-- 024 — Tabel kode verifikasi email driver (tinulung_email_codes)
-- ----------------------------------------------------------------------------
-- Idempotent: aman dijalankan ulang.
--
-- Verifikasi email SUNGGUHAN (11 Des 2026, Andrea: buatkan). Selama ini
-- ganti email driver hanya membuktikan pemilik akun menyetujui (OTP
-- EMAIL_CHANGE ke nomor HP sekarang) — BUKAN bukti kepemilikan alamat
-- email baru. Tabel ini menyimpan kode 6 digit (hash SHA-256, plaintext
-- TIDAK PERNAH disimpan) yang dikirim ke alamat email BARU lewat
-- Resend (pengaturan smtp_settings di tabel settings: host
-- smtp.resend.com, kunci API = password, from noreply@mail.bakulanku.web.id).
--
-- Alur: setelah email baru tersimpan lewat PATCH /drivers (OTP HP),
-- driver meminta kode ke email barunya -> memasukkan kode -> bila benar,
-- email_verified di tinulung_users menjadi true. Kode berlaku 15 menit,
-- maks 5 percobaan per kode, cooldown kirim ulang 60 detik, maks 5x
-- minta kode per jam per driver (pola yang sama dengan OTP HP di
-- app/lib/tinulung-otp.js).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_email_codes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id    uuid NOT NULL REFERENCES tinulung_drivers (id) ON DELETE CASCADE,
  email        text NOT NULL,
  code_hash    text NOT NULL,
  purpose      text NOT NULL DEFAULT 'EMAIL_VERIFY'
    CHECK (purpose IN ('EMAIL_VERIFY')),
  expires_at   timestamptz NOT NULL,
  attempts     int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  verified_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tinulung_email_codes_driver_idx
  ON tinulung_email_codes (driver_id, created_at DESC);

COMMENT ON TABLE tinulung_email_codes IS
  'Kode verifikasi 6 digit ke alamat email baru driver (hash SHA-256). Satu kode hanya untuk satu alamat + satu driver; verifikasi berhasil menandai email_verified=true di tinulung_users.';
