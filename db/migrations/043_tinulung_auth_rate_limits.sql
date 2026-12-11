-- 043 — Rate limit login kata sandi + PIN admin (audit #6, 11 Des 2026).
-- Endpoint login email pelanggan, kata sandi driver/merchant, dan PIN
-- admin sebelumnya tanpa pembatas percobaan/lockout sehingga
-- kredensial bisa ditebak tanpa batas.
--
-- Penghitung disimpan di DB (bukan memori proses) karena deployment
-- serverless punya banyak instance. Logika di
-- app/lib/tinulung-auth-rate-limit.js:
--   * scope 'password'  : per akun (identifier ternormalisasi) +
--     per IP, dipakai bersama jalur pelanggan/driver/merchant.
--     Akun 5 gagal -> kunci 1,2,4,8,16 maks 30 menit; IP 20 gagal
--     -> kunci 5,10,20,40 maks 60 menit.
--   * scope 'admin-pin' : per IP saja, 5 gagal -> kunci 5,10,20,40
--     maks 60 menit. Tanpa penghitung global supaya penyerang dari
--     IP lain tidak bisa mengunci pemilik; kunci pulih sendiri dan
--     percobaan selama terkunci tidak memperpanjangnya.
--   * Penghitung luruh setelah 60 menit tanpa kegagalan; masuk
--     berhasil menghapus penghitung akun.
-- key_hash = SHA-256(scope:jenis:nilai) — email/nomor/IP mentah
-- TIDAK disimpan. Baris lama boleh dibersihkan berkala
-- (updated_at < now() - 7 hari) tanpa dampak.
--
-- Kode FAIL-OPEN bila tabel ini belum ada (42P01) supaya login sah
-- tidak rusak bila migrasi tertinggal — tapi perlindungan rate
-- limit baru aktif setelah migrasi ini diterapkan. Terapkan
-- bersamaan/sebelum deploy kode audit #5/#6.
--
-- Idempotent: aman dijalankan ulang. JANGAN jalankan ke VPS tanpa
-- persetujuan pemilik.
-- ============================================================================

CREATE TABLE IF NOT EXISTS tinulung_auth_rate_limits (
    scope          text NOT NULL,
    key_hash       text NOT NULL,
    fail_count     int NOT NULL DEFAULT 0 CHECK (fail_count >= 0),
    locked_until   timestamptz,
    last_failed_at timestamptz NOT NULL DEFAULT now(),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, key_hash)
);

COMMENT ON TABLE tinulung_auth_rate_limits IS
    'Penghitung kegagalan masuk untuk rate limit + lockout bertahap (audit #6). Satu baris per scope+hash kunci (akun atau IP); nilai mentah tidak disimpan.';
COMMENT ON COLUMN tinulung_auth_rate_limits.key_hash IS
    'SHA-256 hex dari "<scope>:<account|ip>:<identifier ternormalisasi atau IP>".';
COMMENT ON COLUMN tinulung_auth_rate_limits.locked_until IS
    'Percobaan masuk ditolak 429 sampai waktu ini; NULL = tidak terkunci.';

CREATE INDEX IF NOT EXISTS idx_tinulung_auth_rate_limits_updated
    ON tinulung_auth_rate_limits (updated_at);

-- ============================================================================
-- Akhir migrasi 043
-- ============================================================================
