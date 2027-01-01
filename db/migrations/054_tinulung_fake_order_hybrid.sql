-- 054 — Fake order HYBRID (keputusan Diioskyy 1 Jan 2027 22.00 WIB).
-- Laporan pertama: trip diakhiri, akun dibatasi sementara membuat
-- order (maks 7 hari) dan laporan masuk antrean review admin.
-- Laporan kedua dari driver berbeda (yang pertama tidak ditolak
-- admin) atau konfirmasi admin: blokir permanen akun + perangkat.
-- Aditif saja; database bersama Bakulanku tidak diubah destruktif.
ALTER TABLE tinulung_users
  ADD COLUMN IF NOT EXISTS order_restricted_until timestamptz,
  ADD COLUMN IF NOT EXISTS order_restriction_reason text;

ALTER TABLE tinulung_fake_order_reports
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by text,
  ADD COLUMN IF NOT EXISTS review_reason text,
  ADD COLUMN IF NOT EXISTS restriction_until timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'tinulung_fake_order_reports_review_status_check'
  ) THEN
    ALTER TABLE tinulung_fake_order_reports
      ADD CONSTRAINT tinulung_fake_order_reports_review_status_check
      CHECK (review_status IN ('PENDING', 'CONFIRMED', 'DISMISSED'));
  END IF;
END $$;

-- Laporan lama (sebelum hybrid) sudah memblokir akunnya otomatis;
-- tandai CONFIRMED supaya tidak muncul sebagai antrean review dan
-- tetap dihitung bila ada laporan berikutnya.
UPDATE tinulung_fake_order_reports r
   SET review_status = 'CONFIRMED',
       reviewed_at = COALESCE(r.reviewed_at, r.created_at),
       reviewed_by = COALESCE(r.reviewed_by, 'system:pre-hybrid')
  FROM tinulung_users u
 WHERE u.id = r.customer_id
   AND u.blocked_at IS NOT NULL
   AND r.review_status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_fake_reports_customer_status
  ON tinulung_fake_order_reports(customer_id, review_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fake_reports_pending
  ON tinulung_fake_order_reports(created_at DESC)
  WHERE review_status = 'PENDING';
