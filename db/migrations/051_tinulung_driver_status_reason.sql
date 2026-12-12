-- 051 — Alasan status driver REJECTED/SUSPENDED dibaca driver
-- (paket bug sedang T Driver poin 5, 12 Des 2026).
--
-- Sebelumnya tinulung_drivers TIDAK punya kolom alasan: endpoint
-- admin reject/suspend menerima { reason } tapi membuangnya, dan
-- portal driver hanya bisa menampilkan label status tanpa alasan
-- (alasan per-dokumen tetap ada di
-- tinulung_driver_documents.rejection_reason, migrasi 004 — kolom
-- ini khusus keputusan level driver: penolakan pendaftaran /
-- penangguhan akun oleh admin).
--
-- Yang ditambah: status_reason text (nullable). Diisi endpoint
-- admin reject/suspend dari body { reason } (kosong -> NULL, alasan
-- lama tidak basi), dibersihkan saat driver APPROVED lagi.
-- Ditampilkan HANYA ke driver pemilik + admin (serializeDriver
-- selfOrAdmin + GET dokumen pemilik); tidak pernah ke pelanggan.
--
-- BELUM diterapkan ke VPS oleh paket ini — terapkan sebelum
-- deploy kode poin 5 (pola migrasi 050: terapkan, baru
-- push/deploy). Tanpa migrasi ini endpoint reject/suspend +
-- GET dokumen gagal di kolom yang belum ada; alur lain tidak
-- berubah. Aman diulang (IF NOT EXISTS).
ALTER TABLE tinulung_drivers
    ADD COLUMN IF NOT EXISTS status_reason text;

COMMENT ON COLUMN tinulung_drivers.status_reason IS
    'Alasan admin saat driver REJECTED/SUSPENDED (dibaca driver pemilik di portal + jalan banding CS); NULL bila tidak diisi / sudah APPROVED lagi.';
