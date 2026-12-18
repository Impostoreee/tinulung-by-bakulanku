-- 053 — Pengumuman notifikasi customer (Andrea 18 Des 2026 18:51 WIB).
--
-- Kategori notifikasi customer diubah jadi Transaksi / Promo / Info.
-- Transaksi dibaca dari riwayat order + ledger saldo yang sudah ada;
-- Promo & Info TIDAK lagi statis/karangan — isinya hanya pengumuman
-- yang dibuat Andrea sendiri lewat Admin (diskon per layanan untuk
-- Promo; perubahan biaya layanan / maintenance / update untuk Info).
-- Tabel ini fondasi minimalnya: aditif, tabel lama tidak disentuh.
--
-- Jalankan migrasi ini SEBELUM deploy kode klaster ini (pola repo).

CREATE TABLE IF NOT EXISTS tinulung_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('PROMO', 'INFO')),
  title text NOT NULL,
  body text NOT NULL,
  -- Layanan terkait opsional untuk promo per layanan (mis. 'T-Bike').
  service_label text,
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_announcements_customer
  ON tinulung_announcements (category, is_active, created_at DESC);

COMMENT ON TABLE tinulung_announcements IS
  'Pengumuman notifikasi customer kategori PROMO/INFO yang dibuat admin (migrasi 053, Andrea 18 Des 2026). Customer hanya membaca yang aktif dan dalam jendela starts_at/ends_at.';
