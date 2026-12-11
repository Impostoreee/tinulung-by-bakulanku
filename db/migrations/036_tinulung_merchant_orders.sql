-- 036 — T Merchant Batch C: order masuk merchant (11 Des 2026).
-- Order T-Food kini melewati tahap persetujuan warung SEBELUM dicarikan
-- driver: pelanggan pesan -> merchant_status PENDING (warung punya
-- 5 menit untuk menerima/menolak; order terjadwal: jendela respons
-- dibuka 30 menit sebelum scheduled_at, deadline scheduled_at + 5
-- menit) -> ACCEPTED (dengan perkiraan waktu masak) -> PREPARING ->
-- READY -> baru dispatch driver. Ditolak (REJECTED) atau tidak
-- direspons sampai deadline (EXPIRED) = order dibatalkan + refund
-- Saldo + voucher kembali (cancelOrderInTx, pola lama).
--
-- DESAIN TERKUNCI: kolom `status` order TIDAK berubah — state machine
-- + trigger DB (migrasi 012) utuh (SEARCHING/SCHEDULED/ASSIGNED/...).
-- Tahap merchant hidup di kolom baru merchant_* di bawah; NULL untuk
-- order non-food. Gerbang dispatch (POST /api/tinulung/dispatch)
-- menahan pencarian driver selama merchant_status belum READY.
--
-- Push merchant: tinulung_push_subscriptions (migrasi 029, semula
-- khusus driver) kini juga bisa milik akun pengguna (user_id) —
-- pemilik warung menerima push order masuk. driver_id jadi nullable;
-- satu baris wajib punya driver_id ATAU user_id (CHECK). Endpoint
-- tetap unik: satu browser = satu baris, subscribe ulang memindahkan
-- kepemilikan baris itu ke akun yang subscribe terakhir.
--
-- Backfill order T-Food lama: merchant_id diambil dari
-- fare_snapshot.food_order.merchant_id (bila UUID valid dan merchant
-- masih ada — FK) dan merchant_status diisi READY supaya order lama
-- (termasuk yang masih SEARCHING) tidak terjebak menunggu persetujuan
-- warung yang tidak pernah diminta. merchant_ready_at diisi
-- created_at order sebagai penanda historis.
--
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS / DROP CONSTRAINT
-- IF EXISTS / backfill hanya baris merchant_status NULL).
-- BELUM diterapkan ke VPS; terapkan dulu (sesudah 034+035) sebelum
-- deploy kode Batch C.
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

-- ----------------------------------------------------------------------------
-- 1. Kolom tahap merchant di tinulung_orders
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_orders
    ADD COLUMN IF NOT EXISTS merchant_id uuid
        REFERENCES tinulung_food_merchants (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS merchant_status text,
    ADD COLUMN IF NOT EXISTS merchant_prep_minutes int,
    ADD COLUMN IF NOT EXISTS merchant_respond_deadline timestamptz,
    ADD COLUMN IF NOT EXISTS merchant_accepted_at timestamptz,
    ADD COLUMN IF NOT EXISTS merchant_preparing_at timestamptz,
    ADD COLUMN IF NOT EXISTS merchant_ready_at timestamptz,
    ADD COLUMN IF NOT EXISTS merchant_rejected_at timestamptz,
    ADD COLUMN IF NOT EXISTS merchant_reject_reason text;

ALTER TABLE tinulung_orders
    DROP CONSTRAINT IF EXISTS tinulung_orders_merchant_status_check;
ALTER TABLE tinulung_orders
    ADD CONSTRAINT tinulung_orders_merchant_status_check
    CHECK (merchant_status IS NULL OR merchant_status IN
        ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'REJECTED', 'EXPIRED'));

ALTER TABLE tinulung_orders
    DROP CONSTRAINT IF EXISTS tinulung_orders_merchant_prep_check;
ALTER TABLE tinulung_orders
    ADD CONSTRAINT tinulung_orders_merchant_prep_check
    CHECK (merchant_prep_minutes IS NULL
        OR (merchant_prep_minutes >= 5 AND merchant_prep_minutes <= 120));

-- Alasan tolak dari warung (MENU_HABIS/WARUNG_TUTUP/TERLALU_RAMAI/
-- LAINNYA) + TIMEOUT (tidak direspons sampai deadline, diisi sistem).
ALTER TABLE tinulung_orders
    DROP CONSTRAINT IF EXISTS tinulung_orders_merchant_reject_reason_check;
ALTER TABLE tinulung_orders
    ADD CONSTRAINT tinulung_orders_merchant_reject_reason_check
    CHECK (merchant_reject_reason IS NULL OR merchant_reject_reason IN
        ('MENU_HABIS', 'WARUNG_TUTUP', 'TERLALU_RAMAI', 'LAINNYA', 'TIMEOUT'));

-- Antrean order per warung (portal merchant: pending/aktif/riwayat).
CREATE INDEX IF NOT EXISTS idx_tinulung_orders_merchant_queue
    ON tinulung_orders (merchant_id, merchant_status, created_at);
-- Sapuan expire (cron + lazy): hanya baris PENDING yang relevan.
CREATE INDEX IF NOT EXISTS idx_tinulung_orders_merchant_pending_deadline
    ON tinulung_orders (merchant_respond_deadline)
    WHERE merchant_status = 'PENDING';

-- ----------------------------------------------------------------------------
-- 2. Backfill order T-Food lama -> READY (jangan terjebak pending)
-- ----------------------------------------------------------------------------
-- merchant_id hanya bila UUID valid DAN merchant masih ada (FK);
-- merchant_status READY untuk semua order lama yang punya food_order
-- di snapshot, walau merchant-nya sudah terhapus.
UPDATE tinulung_orders o
   SET merchant_id = CASE
           WHEN o.fare_snapshot -> 'food_order' ->> 'merchant_id'
                ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
            AND EXISTS (
                SELECT 1 FROM tinulung_food_merchants m
                 WHERE m.id = (o.fare_snapshot -> 'food_order' ->> 'merchant_id')::uuid)
           THEN (o.fare_snapshot -> 'food_order' ->> 'merchant_id')::uuid
           ELSE o.merchant_id
       END,
       merchant_status = 'READY',
       merchant_ready_at = COALESCE(o.merchant_ready_at, o.created_at)
 WHERE o.merchant_status IS NULL
   AND o.fare_snapshot ? 'food_order'
   AND o.fare_snapshot -> 'food_order' IS NOT NULL
   AND o.fare_snapshot -> 'food_order' <> 'null'::jsonb;

-- ----------------------------------------------------------------------------
-- 3. Push untuk akun pengguna (pemilik merchant), bukan hanya driver
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_push_subscriptions
    ADD COLUMN IF NOT EXISTS user_id uuid
        REFERENCES tinulung_users (id) ON DELETE CASCADE;
ALTER TABLE tinulung_push_subscriptions
    ALTER COLUMN driver_id DROP NOT NULL;

ALTER TABLE tinulung_push_subscriptions
    DROP CONSTRAINT IF EXISTS tinulung_push_subscriptions_owner_check;
ALTER TABLE tinulung_push_subscriptions
    ADD CONSTRAINT tinulung_push_subscriptions_owner_check
    CHECK (driver_id IS NOT NULL OR user_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS tinulung_push_subscriptions_user_idx
    ON tinulung_push_subscriptions (user_id);

COMMENT ON COLUMN tinulung_orders.merchant_id IS
    'Merchant T-Food tujuan order (Batch C). NULL untuk order non-food. Snapshot fare_snapshot.food_order tetap menyimpan rincian item/harga saat pesan.';
COMMENT ON COLUMN tinulung_orders.merchant_status IS
    'Tahap persetujuan warung: PENDING (menunggu respons, maks 5 menit) -> ACCEPTED -> PREPARING -> READY (baru dispatch driver); REJECTED/EXPIRED = order dibatalkan + refund. NULL = non-food. Kolom status order tidak berubah oleh tahap ini.';
COMMENT ON COLUMN tinulung_orders.merchant_prep_minutes IS
    'Perkiraan waktu masak (menit, 5-120) yang dipilih warung saat menerima order.';
COMMENT ON COLUMN tinulung_orders.merchant_respond_deadline IS
    'Batas warung menerima/menolak: order langsung = dibuat + 5 menit; terjadwal = scheduled_at + 5 menit (jendela respons dibuka 30 menit sebelum scheduled_at). Lewat deadline tanpa respons = EXPIRED + order batal.';
COMMENT ON COLUMN tinulung_orders.merchant_reject_reason IS
    'Alasan penolakan: MENU_HABIS, WARUNG_TUTUP, TERLALU_RAMAI, LAINNYA (dari warung) atau TIMEOUT (sistem, tidak direspons).';
COMMENT ON COLUMN tinulung_push_subscriptions.user_id IS
    'Pemilik langganan push dari akun pengguna (mis. pemilik merchant, Batch C). Baris lama milik driver: user_id NULL, driver_id terisi. Satu baris wajib punya driver_id atau user_id.';

-- ============================================================================
-- Akhir migrasi 036
-- ============================================================================
