-- 006 — Plat sudah ada, bearing driver & perbaikan kolom expires_at tawaran
-- ----------------------------------------------------------------------------
-- Idempotent: aman dijalankan ulang.
--
-- 1. last_bearing di tinulung_drivers — sudut arah (bearing) posisi driver
--    terakhir, 0–359,9 derajat (0 = utara). Dipakai pin driver di peta OSM
--    supaya berputar mengikuti arah jalan (pola Kemana: Position.angle),
--    bukan sekadar titik. NULL bila driver belum pernah mengirim arah.
-- 2. expires_at di tinulung_dispatch_attempts — PERBAIKAN BUG: kolom ini
--    dipakai app/lib/tinulung-dispatch.js (INSERT tawaran + expireStaleAttempts)
--    tapi belum pernah dibuat di migrasi 001, sehingga pembuatan tawaran
--    dispatch pasti gagal di runtime. Ditambahkan di sini + di-backfill
--    30 detik setelah offered_at untuk baris lama.
-- 3. Nomor plat kendaraan SUDAH ada sejak migrasi 001 (vehicle_plate) dan
--    SUDAH wajib di form pendaftaran driver — tidak ada perubahan skema
--    untuk plat di migrasi ini; yang ditambah hanya TAMPILAN plat di
--    profil driver + detail order (kode, bukan skema).

ALTER TABLE tinulung_drivers
  ADD COLUMN IF NOT EXISTS last_bearing numeric(5, 1)
    CHECK (last_bearing IS NULL OR (last_bearing >= 0 AND last_bearing < 360));

ALTER TABLE tinulung_dispatch_attempts
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

UPDATE tinulung_dispatch_attempts
   SET expires_at = offered_at + interval '30 seconds'
 WHERE expires_at IS NULL;

COMMENT ON COLUMN tinulung_drivers.last_bearing IS
  'Sudut arah posisi driver terakhir (derajat, 0 = utara). NULL bila belum ada arah.';
COMMENT ON COLUMN tinulung_dispatch_attempts.expires_at IS
  'Batas waktu tawaran dispatch (offered_at + 30 detik).';
