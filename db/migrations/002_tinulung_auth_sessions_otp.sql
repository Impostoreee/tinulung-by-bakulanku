-- ============================================================================
-- Tinulung by Bakulanku — 002: Auth backend (sesi + OTP nomor HP)
-- ----------------------------------------------------------------------------
-- Pola diambil dari studi Kawai0511 bagian D (Auth OTP) — HANYA polanya:
--   * Nomor HP dinormalisasi E.164 (+62).
--   * OTP 6 digit disimpan sebagai HASH (bukan plaintext), kedaluwarsa
--     5 menit, maks 5 percobaan, cooldown kirim ulang 60 detik,
--     rate limit (5x minta/jam, 10x verifikasi/jam per nomor).
--   * Respons API TIDAK PERNAH mengembalikan OTP.
--   * RBAC CUSTOMER / DRIVER / ADMIN.
-- Penyesuaian Tinulung:
--   * Sesi disimpan di Postgres (bukan JWT stateless): token acak
--     32 byte, yang disimpan hanya HASH SHA-256-nya; token dikirim ke
--     klien sebagai cookie httpOnly/secure (bukan localStorage).
--   * Access token 60 menit + refresh token 30 hari (rotasi tiap refresh,
--     pola Kawai: access 15 mnt / refresh 30 hari — access dilonggarkan
--     ke 60 mnt supaya UX web tidak refresh tiap 15 menit).
--   * OTP dikirim lewat WhatsApp OTP Bakulanku yang sudah live
--     (template bakulan_otp, MessageCentral WhatsAppNow) — BUKAN SMS baru.
--     Provider-nya interface di app/lib/tinulung-otp-provider.js.
--   * Login Google + email yang sudah ada TETAP jalan (jalur tambahan
--     OTP HP, bukan pengganti): tinulung_users menyimpan google_sub dan
--     password_hash (scrypt) berdampingan dengan phone.
--   * Identitas kanonis pelanggan = tinulung_users.id (uuid, disimpan
--     sebagai TEXT di tinulung_orders.customer_id yang sudah ada).
--     Order lama yang customer_id-nya masih email (era localStorage)
--     TIDAK otomatis berpindah pemilik — riwayat order lama itu tidak
--     lagi terlihat setelah migrasi ke sesi backend (saldo ledger lama
--     berbasis email juga tidak ikut pindah; saldo dashboard sendiri
--     masih localStorage dan top-up gateway belum live, jadi dampaknya
--     terbatas — dicatat di tinulung-api-notes.md).
--   * Driver: tinulung_drivers.user_id (kolom TEXT, sudah ada di 001)
--     diisi id user (uuid string) saat driver login OTP; sesi driver
--     menyimpan driver_id (uuid tinulung_drivers) untuk anti-IDOR.
--   * Admin: TIDAK ada baris admin bawaan di migrasi ini. PIN admin
--     (env TINULUNG_ADMIN_PIN) dipakai sekali untuk membuat sesi ADMIN
--     lewat POST /api/tinulung/auth/admin; baris user admin dibuat
--     saat itu juga dengan id tetap 00000000-0000-4000-8000-000000000001
--     (lihat app/lib/tinulung-auth.js, ADMIN_USER_ID).
-- Idempotent: aman dijalankan ulang (IF NOT EXISTS / ON CONFLICT /
-- CREATE OR REPLACE + DROP TRIGGER IF EXISTS).
-- Target: Postgres 18, database `bakulan` (VPS 151.244.239.236).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. tinulung_users — satu akun untuk semua jalur masuk
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_users (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    role             text NOT NULL DEFAULT 'CUSTOMER'
        CHECK (role IN ('CUSTOMER', 'DRIVER', 'ADMIN')),
    name             text,
    email            text,
    phone            text,
    google_sub       text,
    password_hash    text,
    email_verified   boolean NOT NULL DEFAULT false,
    phone_verified   boolean NOT NULL DEFAULT false,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_users IS
    'Akun Tinulung (satu akun = satu nama + satu saldo, sejalan dengan akun Bakulanku). email/phone/google_sub unik bila terisi. password_hash format scrypt (lihat tinulung-auth.js); NULL bila akun hanya Google/OTP.';
COMMENT ON COLUMN tinulung_users.phone IS
    'Nomor HP dinormalisasi E.164 (+62...). Satu nomor = satu akun.';
COMMENT ON COLUMN tinulung_users.google_sub IS
    'Subjek Google (sub) dari id_token — pengenal stabil login Google, BUKAN email (email bisa berubah).';

-- Unik bila terisi (partial unique index — NULL boleh banyak).
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_users_email_unique
    ON tinulung_users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_users_phone_unique
    ON tinulung_users (phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_users_google_sub_unique
    ON tinulung_users (google_sub) WHERE google_sub IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tinulung_users_role
    ON tinulung_users (role);

-- ----------------------------------------------------------------------------
-- 2. tinulung_sessions — sesi server-side (token hash, bukan token mentah)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_sessions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid NOT NULL REFERENCES tinulung_users (id) ON DELETE CASCADE,
    role                text NOT NULL CHECK (role IN ('CUSTOMER', 'DRIVER', 'ADMIN')),
    driver_id           uuid REFERENCES tinulung_drivers (id) ON DELETE SET NULL,
    token_hash          text NOT NULL UNIQUE,
    refresh_token_hash  text UNIQUE,
    expires_at          timestamptz NOT NULL,
    refresh_expires_at  timestamptz,
    user_agent          text,
    ip_address          text,
    created_at          timestamptz NOT NULL DEFAULT now(),
    last_used_at        timestamptz NOT NULL DEFAULT now(),
    revoked_at          timestamptz
);
COMMENT ON TABLE tinulung_sessions IS
    'Sesi login Tinulung. Hanya HASH token yang disimpan (SHA-256 hex); token mentah TIDAK PERNAH tersimpan di DB dan hanya ada di cookie httpOnly klien. revoked_at terisi = sesi dicabut (logout / rotasi refresh).';
COMMENT ON COLUMN tinulung_sessions.driver_id IS
    'Terisi hanya untuk sesi DRIVER (uuid tinulung_drivers) — dipakai anti-IDOR: driver hanya trip yang ditugaskan padanya.';

CREATE INDEX IF NOT EXISTS idx_tinulung_sessions_user
    ON tinulung_sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_sessions_expires
    ON tinulung_sessions (expires_at) WHERE revoked_at IS NULL;

-- ----------------------------------------------------------------------------
-- 3. tinulung_otp_codes — kode OTP HP (hash saja, tanpa plaintext)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_otp_codes (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    phone        text NOT NULL,
    code_hash    text NOT NULL,
    purpose      text NOT NULL DEFAULT 'LOGIN'
        CHECK (purpose IN ('LOGIN')),
    attempts     int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    expires_at   timestamptz NOT NULL,
    verified_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_otp_codes IS
    'OTP login nomor HP (pola Kawai0511 D). Hanya HASH SHA-256 kode 6 digit yang disimpan; kode mentah tidak pernah ditulis ke DB, log, atau respons API. Kedaluwarsa 5 menit, maks 5 percobaan per kode; cooldown + rate limit ditegakkan di aplikasi (tinulung-otp.js).';
COMMENT ON COLUMN tinulung_otp_codes.phone IS
    'Nomor HP E.164 (+62...).';

CREATE INDEX IF NOT EXISTS idx_tinulung_otp_codes_phone_created
    ON tinulung_otp_codes (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_otp_codes_active
    ON tinulung_otp_codes (phone, expires_at)
    WHERE verified_at IS NULL;

-- ----------------------------------------------------------------------------
-- Trigger updated_at untuk tinulung_users
-- (tinulung_set_updated_at sudah dibuat di migrasi 001)
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_tinulung_users_updated_at ON tinulung_users;
CREATE TRIGGER trg_tinulung_users_updated_at
    BEFORE UPDATE ON tinulung_users
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

-- ============================================================================
-- Akhir migrasi 002
-- ============================================================================
