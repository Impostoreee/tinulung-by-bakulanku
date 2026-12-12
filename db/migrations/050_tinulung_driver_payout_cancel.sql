-- 050 — Pembatalan penarikan driver oleh driver sendiri
-- (paket bug sedang T Driver poin 4, 12 Des 2026).
-- Permintaan REQUESTED bisa dibatalkan driver pemiliknya lewat
-- POST /drivers/me/payouts/[id]/cancel: status jadi CANCELLED dan
-- reserve-nya lepas seketika (reserve adalah turunan baris
-- REQUESTED, migrasi 047 — tidak ada entri ledger yang perlu
-- dibalik karena saldo memang belum dipotong saat REQUESTED).
-- Barisnya TIDAK dihapus: riwayat penarikan tetap jujur, dan
-- unique index parsial satu REQUESTED aktif (047) otomatis tidak
-- lagi menghitung baris CANCELLED.
--
-- Yang ditambah: nilai status 'CANCELLED' pada CHECK status
-- (migrasi 027) + kolom cancelled_at untuk waktu pembatalannya
-- (reviewed_at tetap khusus keputusan admin PAID/REJECTED).
-- Nama constraint CHECK inline migrasi 027 adalah nama bawaan
-- Postgres tinulung_driver_payouts_status_check; DROP ... IF
-- EXISTS + ADD dengan nama yang sama membuat migrasi ini aman
-- diulang.
--
-- BELUM diterapkan ke VPS oleh paket ini — terapkan sebelum
-- deploy kode pembatalan (pola migrasi 027/047: terapkan, baru
-- push/deploy). Tanpa migrasi ini endpoint batal gagal di CHECK
-- status; alur REQUESTED/PAID/REJECTED existing tidak berubah.
ALTER TABLE tinulung_driver_payouts
    DROP CONSTRAINT IF EXISTS tinulung_driver_payouts_status_check;
ALTER TABLE tinulung_driver_payouts
    ADD CONSTRAINT tinulung_driver_payouts_status_check
    CHECK (status IN ('REQUESTED', 'PAID', 'REJECTED', 'CANCELLED'));

ALTER TABLE tinulung_driver_payouts
    ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

COMMENT ON COLUMN tinulung_driver_payouts.cancelled_at IS
    'Waktu driver membatalkan sendiri permintaannya (status CANCELLED); reserve lepas saat itu juga.';
