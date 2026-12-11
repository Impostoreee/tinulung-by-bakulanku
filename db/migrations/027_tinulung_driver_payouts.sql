-- 027 — Penarikan saldo driver — 11 Des 2026.
-- Satu baris per permintaan penarikan saldo driver. Saldo TIDAK
-- dipotong saat permintaan dibuat — baru dipotong (debit ledger
-- DRIVER_PAYABLE, ref_type PAYOUT) saat admin menandai dibayar.
-- Transfer bank dilakukan admin secara manual di luar aplikasi
-- (TIDAK ada transfer bank otomatis / gateway payout); halaman
-- admin hanya mencatat hasilnya. Status REQUESTED = menunggu
-- diproses admin; PAID = sudah dibayar + saldo terpotong;
-- REJECTED = ditolak admin, saldo tidak berubah.
-- BELUM diterapkan ke VPS; terapkan sebelum deploy kode penarikan
-- (pola migrasi 019/022: terapkan, baru push/deploy).
CREATE TABLE IF NOT EXISTS tinulung_driver_payouts (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id       uuid NOT NULL REFERENCES tinulung_drivers (id) ON DELETE CASCADE,
    amount          bigint NOT NULL CHECK (amount > 0),
    bank_name       text NOT NULL,
    account_number  text NOT NULL,
    account_holder  text NOT NULL,
    status          text NOT NULL DEFAULT 'REQUESTED'
        CHECK (status IN ('REQUESTED', 'PAID', 'REJECTED')),
    admin_note      text,
    requested_at    timestamptz NOT NULL DEFAULT now(),
    reviewed_at     timestamptz
);
CREATE INDEX IF NOT EXISTS idx_tinulung_driver_payouts_driver
    ON tinulung_driver_payouts (driver_id, requested_at DESC);
COMMENT ON TABLE tinulung_driver_payouts IS
    'Permintaan penarikan saldo driver. Transfer bank manual oleh admin; saldo dipotong saat status jadi PAID.';
