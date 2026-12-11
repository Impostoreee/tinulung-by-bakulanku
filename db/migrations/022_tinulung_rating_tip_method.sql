-- 022 — Tip driver: cara bayar tip di tinulung_ratings (11 Des 2026).
-- Kartu tip di layar selesai-trip: pelanggan memilih Saldo (BALANCE —
-- dipotong dari Saldo pelanggan dan dikreditkan 100% ke DRIVER_PAYABLE,
-- tanpa potongan komisi) atau QRIS (QRIS — dibayar lewat invoice Duitku,
-- dikreditkan ke driver saat callback terverifikasi diterima).
-- Tunai TIDAK menjadi pilihan tip (keputusan Andrea 11 Des 10:55 WIB).
-- tip_paid: true bila tip sudah dibayar (Saldo langsung lunas; QRIS lunas
-- saat callback). Tip Rp0 selalu tip_paid=true (tidak ada yang dibayar).
-- BELUM diterapkan ke VPS; terapkan dulu sebelum deploy kode yang memakai
-- kolom ini (pola migrasi 019: terapkan, baru push/deploy).
ALTER TABLE tinulung_ratings
  ADD COLUMN IF NOT EXISTS tip_method text NOT NULL DEFAULT 'BALANCE'
    CHECK (tip_method IN ('BALANCE', 'QRIS'));

ALTER TABLE tinulung_ratings
  ADD COLUMN IF NOT EXISTS tip_paid boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN tinulung_ratings.tip_method IS
  'Cara bayar tip: BALANCE = dipotong dari Saldo pelanggan, 100% ke driver; QRIS = invoice Duitku, 100% ke driver setelah lunas.';
COMMENT ON COLUMN tinulung_ratings.tip_paid IS
  'Apakah tip sudah dibayar (Saldo: langsung true; QRIS: true setelah callback Duitku terverifikasi).';
