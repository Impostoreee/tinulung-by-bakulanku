-- ============================================================================
-- 019 — Pemberhentian / multi-stop pada order (maks 5 stop)
-- ============================================================================
-- Perintah Andrea 11 Des 2026: sekali pesanan, penumpang bisa mengatur
-- berhenti di beberapa alamat lalu lanjut ke tujuan — maksimal 5
-- pemberhentian. Rute + tarif dihitung klien dari jarak TOTAL
-- (jemput -> stop -> tujuan) lewat TomTom; server hanya menyimpan
-- daftar stop apa adanya (JSONB) dan menegakkan maks 5 + koordinat
-- valid di POST /orders. Driver melihat stop di kartu tawaran,
-- pelanggan di Aktivitas, admin di detail order.
-- Aman diulang (idempotent): ADD COLUMN IF NOT EXISTS.
-- ============================================================================

ALTER TABLE tinulung_orders
    ADD COLUMN IF NOT EXISTS stops jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN tinulung_orders.stops IS
    'Pemberhentian multi-stop (maks 5): [{address, lat, lng}] urut dari jemput ke tujuan. [] = tanpa stop.';
