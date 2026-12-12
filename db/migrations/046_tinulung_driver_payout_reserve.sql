-- 046 — Reserve payout driver (klaster D poin 9, 12 Des 2026).
-- Permintaan tarik berstatus REQUESTED menahan (me-reserve) jumlahnya:
-- saldo efektif dompet = DRIVER_PAYABLE - total REQUESTED, dan saldo
-- efektif itulah yang dipakai gerbang accept, payload tawaran, batas
-- tarik berikutnya, dan koreksi admin. Bonus tidak ikut reserve.
-- Reserve TIDAK butuh kolom/tabel baru: jumlah tertahan diturunkan
-- dari baris REQUESTED yang sudah ada (migrasi 027), saldo ledger
-- tetap baru dipotong saat admin menandai PAID (debit dari reserve).
--
-- Yang ditambah migrasi ini hanya penegakan server "satu permintaan
-- aktif per driver" sebagai jaring terakhir di database, melengkapi
-- transaksi + kunci advisory saldo driver di POST
-- /drivers/me/payouts. Dua request bersamaan tidak bisa sama-sama
-- menjadi REQUESTED; yang kalah menerima unique_violation (23505)
-- dan route memetakannya ke 409 HAS_ACTIVE_REQUEST.
--
-- PERINGATAN sebelum menerapkan: bila data lama sudah punya driver
-- dengan >1 baris REQUESTED (mungkin dari balapan sebelum reserve),
-- pembuatan index GAGAL. Periksa dulu:
--   SELECT driver_id, COUNT(*) FROM tinulung_driver_payouts
--    WHERE status = 'REQUESTED' GROUP BY driver_id HAVING COUNT(*) > 1;
-- Selesaikan duplikatnya lewat admin (PAID/REJECTED) sebelum migrasi
-- ini diterapkan. JANGAN menghapus baris permintaan begitu saja.
--
-- Nomor 046 dipilih karena klaster lain menulis 045 (unique HP);
-- koordinator mengurutkan ulang bila perlu. BELUM diterapkan ke VPS
-- oleh klaster ini — terapkan sebelum deploy kode reserve (pola
-- migrasi 027: terapkan, baru push/deploy). Kode reserve sendiri
-- tetap benar tanpa index ini (kunci advisory + cek aktif), index
-- hanya menutup balapan di luar kunci itu.
CREATE UNIQUE INDEX IF NOT EXISTS uq_tinulung_driver_payouts_one_requested
    ON tinulung_driver_payouts (driver_id)
    WHERE status = 'REQUESTED';

COMMENT ON INDEX uq_tinulung_driver_payouts_one_requested IS
    'Satu permintaan penarikan REQUESTED aktif per driver; jumlahnya me-reserve saldo efektif dompet sampai PAID/REJECTED.';
