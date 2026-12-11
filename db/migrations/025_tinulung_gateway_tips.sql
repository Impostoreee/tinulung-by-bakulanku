-- 025 — Pembayaran tip via QRIS (Duitku) — 11 Des 2026.
-- (Nomor 023 sudah dipakai room Driver untuk purpose REGISTRATION;
--  024 untuk tinulung_email_codes. File ini 025.)
-- Pola sama seperti tinulung_gateway_topups (migrasi 005): satu baris per
-- invoice tip, status PENDING sampai callback Duitku terverifikasi
-- diterima (lihat creditGatewayTip di app/lib/tinulung-gateway.js).
-- merchant_order_id berawalan TIP- supaya callback bisa membedakan tip
-- dari top-up (top-up: TP-). Yang dikredit SELALU amount yang tercatat
-- di sini, bukan angka dari callback; idempotency ledger `tip:<order_id>`
-- (satu rating per order, jadi satu cara bayar tip per order).
-- BELUM diterapkan ke VPS; terapkan bersama 022 sebelum deploy kode tip
-- QRIS (pola migrasi 019: terapkan, baru push/deploy).
CREATE TABLE IF NOT EXISTS tinulung_gateway_tips (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id            uuid NOT NULL REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    customer_id         text NOT NULL,
    driver_id           text NOT NULL,
    gateway             text NOT NULL CHECK (gateway IN ('duitku')),
    merchant_order_id   text NOT NULL UNIQUE,
    amount              int NOT NULL CHECK (amount > 0),
    status              text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'EXPIRED')),
    payment_url         text,
    gateway_reference   text,
    gateway_payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
    paid_at             timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE tinulung_gateway_tips IS
  'Invoice tip driver via QRIS (Duitku). Lunas -> kredit 100% ke DRIVER_PAYABLE + tandai tip_paid di tinulung_ratings.';
