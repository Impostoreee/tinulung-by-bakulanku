-- ============================================================================
-- Tinulung by Bakulanku — 005: Top-up saldo lewat gateway (Duitku / DANA)
-- ----------------------------------------------------------------------------
-- Menindaklanjuti deploy Kawai0511 (butir yang masih jadi catatan):
-- top-up gateway. Sebelum migrasi ini, POST /api/tinulung/wallet hanya
-- mencatat niat top-up sebagai entri ledger net-nol PENDING_GATEWAY —
-- saldo TIDAK bertambah dan tidak ada invoice gateway.
--
-- Alur sesudah migrasi ini (saldo HANYA bertambah dari callback terverifikasi):
--   1. POST /api/tinulung/wallet { amount, gateway: 'duitku'|'dana', ... }
--      -> baris tinulung_gateway_topups (status PENDING) + invoice gateway
--         (Duitku Pop / DANA Hosted Checkout) -> klien diarahkan ke
--         paymentUrl gateway. Entri ledger net-nol niat tetap dicatat
--         seperti sebelumnya (idempotency_key klien).
--   2. Gateway mengirim callback/notifikasi ke
--         POST /api/tinulung/wallet/duitku-callback   (form-urlencoded,
--            signature MD5 — pola backend Bakulanku lib/duitku.js)
--         POST /api/tinulung/wallet/dana-notify      (JSON + signature
--            SNAP RSA — pola backend Bakulanku lib/dana.js)
--      -> signature diverifikasi DULU; bila sah dan status sukses,
--         baris top-up dikunci (FOR UPDATE) dan HANYA bila masih PENDING
--         dikredit ke ledger CUSTOMER_WALLET:<customer_id> sebesar
--         amount yang TERCATAT di database (bukan angka dari gateway),
--         idempotency_key 'topup:<merchant_order_id>'.
--      -> Callback/notifikasi ganda tidak menambah saldo dua kali.
--
-- STATUS GATEWAY (10 Des 2026 — JANGAN klaim sebaliknya):
--   * Duitku Production merchant D26145 masih Inactive (belum disetujui
--     Duitku). Mode default 'sandbox'; mode 'production' HANYA bila
--     env DUITKU_MODE=production DAN merchant sudah aktif.
--   * DANA masih 'Production Testing' (5 trx/hari, Rp50.000/hari),
--     tombol Go Live belum ada. Mode default 'sandbox'.
--   * Sampai keduanya aktif, top-up produksi TIDAK BISA jalan; kode di
--     sini siap dipakai begitu kredensial + aktivasi beres.
--
-- Kredensial gateway dibaca dari env (lihat app/lib/tinulung-gateway.js),
-- TIDAK PERNAH hardcode dan TIDAK PERNAH ditulis ke log/respons.
-- Idempotent: aman dijalankan ulang (IF NOT EXISTS / ON CONFLICT).
-- Target: Postgres 18, database `bakulan` (VPS 151.244.239.236).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- tinulung_gateway_topups — satu baris per percobaan top-up via gateway.
-- merchant_order_id: kode TP-... yang dikirim ke gateway sebagai
--   merchantOrderId (Duitku) / partnerReferenceNo (DANA). UNIK — inilah
--   kunci idempotency antar-gateway dan kunci kredit ledger.
-- amount: nominal top-up yang dikredit (Rp, bilangan bulat). Fee gateway
--   (bila ada) TIDAK masuk saldo; dicatat terpisah di fee_amount.
-- status: PENDING -> PAID (callback sah, saldo dikredit) atau
--   FAILED / EXPIRED (gateway menyatakan batal/kedaluwarsa).
-- gateway_reference: reference dari gateway (Duitku `reference` /
--   DANA `referenceNo`), untuk pelacakan manual di dashboard gateway.
-- gateway_payload: payload callback/notifikasi terakhir (audit; tanpa
--   kredensial — callback tidak membawa kredensial).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_gateway_topups (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id         text NOT NULL,
    gateway             text NOT NULL CHECK (gateway IN ('duitku', 'dana')),
    merchant_order_id   text NOT NULL UNIQUE,
    amount              int NOT NULL CHECK (amount > 0),
    fee_amount          int NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
    status              text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'EXPIRED')),
    payment_url         text,
    gateway_reference   text,
    gateway_payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
    paid_at             timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tinulung_gateway_topups_customer
    ON tinulung_gateway_topups (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_gateway_topups_status
    ON tinulung_gateway_topups (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_tinulung_gateway_topups_updated_at
    ON tinulung_gateway_topups;
CREATE TRIGGER trg_tinulung_gateway_topups_updated_at
    BEFORE UPDATE ON tinulung_gateway_topups
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

COMMENT ON TABLE tinulung_gateway_topups IS
    'Percobaan top-up saldo via gateway. Saldo HANYA bertambah lewat callback/notifikasi gateway yang signature-nya terverifikasi (lihat app/lib/tinulung-gateway.js creditGatewayTopup).';
COMMENT ON COLUMN tinulung_gateway_topups.merchant_order_id IS
    'Kode TP-... unik; merchantOrderId Duitku / partnerReferenceNo DANA; kunci idempotency kredit ledger (topup:<kode>).';
COMMENT ON COLUMN tinulung_gateway_topups.amount IS
    'Nominal yang dikredit ke dompet (Rp). Selalu nominal tercatat di DB, bukan angka dari gateway.';
