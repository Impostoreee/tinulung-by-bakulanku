-- 028 — Sistem laporan pelanggan (11 Des 2026).
-- Form laporan di /tanya-jawab/laporan (dulu hanya keadaan kosong):
-- pelanggan memilih kategori, boleh menautkan order miliknya, menulis
-- pesan; laporan tersimpan di sini dan ditangani admin lewat
-- /admin/customer-reports (baca + ubah status).
-- Status: OPEN (baru) -> IN_PROGRESS (sedang ditangani) -> RESOLVED
-- (selesai). admin_note diisi admin bila perlu (tampil ke pelanggan
-- apa adanya). Kategori: DRIVER (masalah driver/layanan), PAYMENT
-- (pembayaran/saldo), APP (aplikasi/error), OTHER (lainnya).
-- BELUM diterapkan ke VPS; terapkan dulu sebelum deploy kode laporan
-- (pola migrasi 019: terapkan, baru push/deploy).
CREATE TABLE IF NOT EXISTS tinulung_customer_reports (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id     uuid NOT NULL REFERENCES tinulung_users (id) ON DELETE CASCADE,
    reporter_role   text NOT NULL DEFAULT 'CUSTOMER'
        CHECK (reporter_role IN ('CUSTOMER')),
    order_id        uuid REFERENCES tinulung_orders (id) ON DELETE SET NULL,
    category        text NOT NULL
        CHECK (category IN ('DRIVER', 'PAYMENT', 'APP', 'OTHER')),
    message         text NOT NULL
        CHECK (char_length(message) >= 10 AND char_length(message) <= 2000),
    status          text NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
    admin_note      text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tinulung_customer_reports_reporter
    ON tinulung_customer_reports (reporter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_customer_reports_status
    ON tinulung_customer_reports (status, created_at DESC);

COMMENT ON TABLE tinulung_customer_reports IS
  'Laporan pelanggan dari /tanya-jawab/laporan. Status OPEN -> IN_PROGRESS -> RESOLVED; ditangani admin di /admin/customer-reports.';
