-- ============================================================================
-- Tinulung by Bakulanku — 003: Outbox event realtime (chat / status / lokasi)
-- ----------------------------------------------------------------------------
-- Menopang realtime Pusher (lihat app/lib/tinulung-realtime.js):
-- setiap event order (chat:message, order:status, location:update) dicatat
-- dulu ke tabel ini (outbox), baru diterbitkan ke Pusher. Tabel ini juga
-- sumber polling cerdas GET /api/tinulung/orders/[id]/events?since= saat
-- WebSocket tidak tersedia — jadi chat & tracking tetap jalan tanpa Pusher.
--
-- Retensi: event hanya berguna beberapa jam (mengejar ketinggalan saat
-- connect). Hapus berkala, mis. cron/maintenance:
--   DELETE FROM tinulung_realtime_events
--    WHERE created_at < now() - interval '7 days';
--
-- PERBAIKAN SKEMA (ditemukan saat membangun realtime, 10 Des 2026):
-- migrasi 001 membuat tinulung_chat_messages dengan kolom `body`, tapi
-- route chat (app/api/tinulung/orders/[id]/chat/route.js) memakai kolom
-- `message` (SELECT/INSERT `message`). Supaya route itu jalan apa pun
-- varian skema yang sudah terlanjur live di VPS, migrasi ini memastikan
-- kolom `message` ada dan menyalin isi `body` lama bila ada.
-- Idempotent: aman dijalankan ulang.
-- Target: Postgres 18, database `bakulan` (VPS 151.244.239.236).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. tinulung_realtime_events — outbox event per order
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_realtime_events (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id   uuid NOT NULL REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    event      text NOT NULL
        CHECK (event IN ('chat:message', 'order:status', 'location:update')),
    payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_realtime_events IS
    'Outbox event realtime per order. Ditulis setiap chat/status/lokasi berubah; dibaca polling cerdas ?since= dan diterbitkan ke Pusher bila dikonfigurasi. Bukan data demo — hanya event nyata.';
COMMENT ON COLUMN tinulung_realtime_events.payload IS
    'Isi event apa adanya: { order_id, event, at, message? | status? | location? }. Tidak berisi tarif per-km / pendapatan driver / pembagian hasil.';

CREATE INDEX IF NOT EXISTS idx_tinulung_realtime_events_order_created
    ON tinulung_realtime_events (order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tinulung_realtime_events_created
    ON tinulung_realtime_events (created_at);

-- ----------------------------------------------------------------------------
-- 2. Perbaikan kolom chat: pastikan `message` ada (route memakai `message`)
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_chat_messages
    ADD COLUMN IF NOT EXISTS message text;

-- Bila skema lama masih punya `body`, salin isinya ke `message` supaya
-- riwayat chat lama tidak hilang. (DO block: aman bila kolom `body`
-- sudah tidak ada.)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_name = 'tinulung_chat_messages' AND column_name = 'body'
    ) THEN
        UPDATE tinulung_chat_messages
           SET message = body
         WHERE message IS NULL AND body IS NOT NULL;
    END IF;
END $$;

-- ============================================================================
-- Akhir migrasi 003
-- ============================================================================
