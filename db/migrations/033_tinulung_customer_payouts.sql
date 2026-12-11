-- 033 — Penarikan saldo pelanggan — 11 Des 2026.
-- Satu baris per permintaan penarikan saldo pelanggan (meniru bentuk
-- tinulung_driver_payouts, migrasi 027). Saldo TIDAK dipotong saat
-- permintaan dibuat — baru dipotong (debit ledger CUSTOMER_WALLET,
-- ref_type PAYOUT, idempotency customer-payout:<id>) saat admin
-- menandai dibayar. Transfer bank dilakukan admin secara manual di
-- luar aplikasi (TIDAK ada transfer bank otomatis / gateway payout);
-- halaman admin hanya mencatat hasilnya. Status PENDING = menunggu
-- diproses admin; PAID = sudah dibayar + saldo terpotong;
-- REJECTED = ditolak admin, saldo tidak berubah.
-- Parameter (Andrea 11 Des 2026): min penarikan Rp25.000 (sama
-- seperti driver), TANPA biaya penarikan, hanya satu permintaan
-- PENDING per pelanggan (dijaga juga oleh unique index parsial di
-- bawah), admin bisa menolak (alasan wajib, meniru pola driver).
-- BELUM diterapkan ke VPS; terapkan sebelum deploy kode penarikan
-- pelanggan (pola migrasi 019/022/027: terapkan, baru push/deploy).
CREATE TABLE IF NOT EXISTS tinulung_customer_payouts (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id     uuid NOT NULL REFERENCES tinulung_users (id) ON DELETE CASCADE,
    amount          bigint NOT NULL CHECK (amount > 0),
    bank_name       text NOT NULL,
    account_number  text NOT NULL,
    account_holder  text NOT NULL,
    status          text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PAID', 'REJECTED')),
    admin_note      text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    processed_at    timestamptz
);
CREATE INDEX IF NOT EXISTS idx_tinulung_customer_payouts_customer
    ON tinulung_customer_payouts (customer_id, created_at DESC);
-- Hanya satu permintaan PENDING per pelanggan (jaring pengaman di
-- level DB selain cek di API).
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_customer_payouts_one_pending
    ON tinulung_customer_payouts (customer_id) WHERE status = 'PENDING';
COMMENT ON TABLE tinulung_customer_payouts IS
    'Permintaan penarikan saldo pelanggan. Transfer bank manual oleh admin; saldo dipotong saat status jadi PAID. Min Rp25.000, tanpa biaya penarikan.';
