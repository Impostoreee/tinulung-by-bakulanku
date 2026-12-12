-- ============================================================================
-- Tinulung by Bakulanku — 045: Anti akun driver dobel (unik nomor HP + email)
-- ----------------------------------------------------------------------------
-- Latar: tinulung_users sudah unik phone/email sejak migrasi 002, tapi
-- tinulung_drivers (001) TIDAK punya indeks unik apa pun — dua baris
-- driver dengan nomor HP yang sama hanya dicegah cek-then-insert di
-- POST /api/tinulung/drivers, yang kalah balapan pendaftaran bersamaan.
-- Akibatnya login OTP bisa memilih baris driver yang tidak deterministik.
--
-- Bentuk tersimpan (yang diindeks):
--   * phone — selalu ternormalisasi E.164 (+62...) oleh normalizePhone
--     (app/lib/tinulung-helpers.js) di pendaftaran maupun ganti nomor
--     Edit Profil, jadi indeks unik pada kolom apa adanya sudah tepat.
--   * email — pendaftaran kini menyimpan huruf kecil dan ganti email
--     Edit Profil juga huruf kecil, tapi baris lama bisa berhuruf
--     campuran, jadi indeks memakai ekspresi lower(email).
-- Keduanya parsial (WHERE ... IS NOT NULL): NULL boleh banyak, sama
-- seperti indeks unik tinulung_users di 002.
--
-- Aman/idempoten: IF NOT EXISTS di semua indeks. Saat migrasi ini
-- ditulis belum ada driver terdaftar, jadi tidak ada data dobel yang
-- menghalangi pembuatan indeks; bila kelak dijalankan di basis data
-- yang ternyata punya duplikat, CREATE UNIQUE INDEX akan gagal dengan
-- jelas (bukan diam-diam menghapus data) dan duplikatnya harus
-- dibereskan manual dulu.
-- Target: Postgres 18, database `bakulan` (VPS 151.244.239.236).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.
-- ============================================================================

-- Satu nomor HP = satu driver.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_drivers_phone_unique
    ON tinulung_drivers (phone) WHERE phone IS NOT NULL;

-- Satu email = satu driver (tidak peka huruf besar/kecil).
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_drivers_email_unique
    ON tinulung_drivers (lower(email)) WHERE email IS NOT NULL;

-- Penegasan ulang indeks unik akun login (sudah ada sejak 002 dengan
-- nama yang sama — IF NOT EXISTS membuatnya no-op bila sudah ada,
-- dan menjamin anti-dobel tetap berlaku bila 002 pernah terlewat).
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_users_email_unique
    ON tinulung_users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_users_phone_unique
    ON tinulung_users (phone) WHERE phone IS NOT NULL;

COMMENT ON INDEX idx_tinulung_drivers_phone_unique IS
    'Anti akun driver dobel: satu nomor HP (E.164 +62) = satu driver.';
COMMENT ON INDEX idx_tinulung_drivers_email_unique IS
    'Anti akun driver dobel: satu email (lower) = satu driver.';
