-- ============================================================================
-- Tinulung by Bakulanku — 001: Fondasi skema database
-- ----------------------------------------------------------------------------
-- Pola diambil dari studi Kawai0511 (database/migrations/005, 006, 006c,
-- 008, 009, 010) — HANYA pola/skema, bukan salinan kode mentah.
-- Penyesuaian Tinulung:
--   * Tarif = rumus Nujek x80% (BUKAN angka Banjarmasin Kawai).
--   * Bagi hasil 95% driver / 5% Bakulanku (BUKAN 85/15 Kawai).
--   * Surge multiplier ada sebagai kolom (default 1.00) tapi TIDAK dipakai.
--   * Tanpa data demo/palsu — hanya seed tarif.
--   * Wilayah: Karesidenan Madiun.
-- Idempotent: aman dijalankan ulang (IF NOT EXISTS / ON CONFLICT /
-- CREATE OR REPLACE + DROP TRIGGER IF EXISTS).
-- Target: Postgres 18, database `bakulan` (VPS 151.244.239.236).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Fungsi utilitas
-- ----------------------------------------------------------------------------

-- (a) updated_at otomatis
CREATE OR REPLACE FUNCTION tinulung_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

-- (b) Validasi transisi status order.
--     Alur legal: SEARCHING -> ASSIGNED -> ARRIVED -> IN_TRIP -> COMPLETED
--     CANCELLED hanya dari SEARCHING / ASSIGNED / ARRIVED.
--     COMPLETED dan CANCELLED adalah status akhir.
CREATE OR REPLACE FUNCTION tinulung_validate_order_status_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
        RETURN NEW;
    END IF;

    IF NOT (
        (OLD.status = 'SEARCHING' AND NEW.status IN ('ASSIGNED', 'CANCELLED')) OR
        (OLD.status = 'ASSIGNED'  AND NEW.status IN ('ARRIVED', 'CANCELLED')) OR
        (OLD.status = 'ARRIVED'   AND NEW.status IN ('IN_TRIP', 'CANCELLED')) OR
        (OLD.status = 'IN_TRIP'   AND NEW.status = 'COMPLETED')
    ) THEN
        RAISE EXCEPTION 'Transisi status order ilegal: % -> % (order %)',
            OLD.status, NEW.status, OLD.id
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;

-- (c) Catat otomatis setiap perubahan status ke tinulung_order_state_logs.
--     changed_by/changed_by_role diisi 'system'/'SYSTEM' oleh trigger;
--     aplikasi boleh menyisipkan baris log manual dengan aktor sebenarnya
--     bila alur aplikasi mencatat transisi sendiri di luar trigger ini.
CREATE OR REPLACE FUNCTION tinulung_log_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO tinulung_order_state_logs
            (order_id, from_status, to_status, changed_by, changed_by_role, note)
        VALUES
            (NEW.id, NULL, NEW.status, 'system', 'SYSTEM', 'Order dibuat');
        RETURN NEW;
    END IF;

    IF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO tinulung_order_state_logs
            (order_id, from_status, to_status, changed_by, changed_by_role, note)
        VALUES
            (NEW.id, OLD.status, NEW.status, 'system', 'SYSTEM',
             'Status berubah otomatis (trigger)');
    END IF;

    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. tinulung_orders
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_orders (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id         text NOT NULL,
    customer_name       text,
    customer_phone      text,
    service_type        text NOT NULL
        CHECK (service_type IN ('T-Bike', 'T-Car', 'T-Delivere', 'T-Food')),
    variant             text,
    status              text NOT NULL DEFAULT 'SEARCHING'
        CHECK (status IN ('SEARCHING', 'ASSIGNED', 'ARRIVED', 'IN_TRIP',
                          'COMPLETED', 'CANCELLED')),
    pickup_address      text,
    pickup_lat          numeric(10, 7),
    pickup_lng          numeric(10, 7),
    destination_address text,
    destination_lat     numeric(10, 7),
    destination_lng     numeric(10, 7),
    distance_km         numeric(10, 3),
    duration_min        int CHECK (duration_min IS NULL OR duration_min >= 0),
    fare_snapshot       jsonb NOT NULL DEFAULT '{}'::jsonb,
    total_fare          int CHECK (total_fare IS NULL OR total_fare >= 0),
    payment_method      text
        CHECK (payment_method IN ('Tunai', 'QRIS', 'Saldo')),
    driver_id           uuid,
    cancelled_at        timestamptz,
    cancel_reason       text,
    version             int NOT NULL DEFAULT 1,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_orders IS
    'Order Tinulung (T-Bike/T-Car/T-Delivere/T-Food). total_fare dalam Rupiah (integer). version = optimistic locking.';

-- ----------------------------------------------------------------------------
-- 2. tinulung_order_state_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_order_state_logs (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        uuid NOT NULL REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    from_status     text,
    to_status       text NOT NULL,
    changed_by      text,
    changed_by_role text,
    note            text,
    created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_order_state_logs IS
    'Jejak setiap transisi status order (diisi otomatis oleh trigger).';

-- ----------------------------------------------------------------------------
-- 3. tinulung_tariff_configurations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_tariff_configurations (
    id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    service_key                 text NOT NULL UNIQUE,
    service_label               text NOT NULL,
    base_fare                   int NOT NULL CHECK (base_fare >= 0),
    per_km_rate                 int NOT NULL CHECK (per_km_rate >= 0),
    per_minute_rate             int NOT NULL DEFAULT 0 CHECK (per_minute_rate >= 0),
    minimum_fare                int NOT NULL CHECK (minimum_fare >= 0),
    platform_commission_percent numeric(5, 2) NOT NULL DEFAULT 5
        CHECK (platform_commission_percent >= 0 AND platform_commission_percent <= 100),
    surge_multiplier            numeric(5, 2) NOT NULL DEFAULT 1.00
        CHECK (surge_multiplier >= 0),
    is_active                   boolean NOT NULL DEFAULT true,
    created_at                  timestamptz NOT NULL DEFAULT now(),
    updated_at                  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_tariff_configurations IS
    'Parameter tarif per layanan/varian. Rumus: total = max(base + jarak x per_km + durasi x per_minute, minimum). Surge TIDAK dipakai (tetap 1.00).';

-- Seed tarif Tinulung — rumus Nujek x80% (diputuskan 9 Des 2026).
--   T-Bike (Motor)          : 6.160 + 2.640/km
--   T-Car Hemat             : 11.440 + 6.160/km
--   T-Car XL (= 1,2x Hemat) : 13.728 + 7.392/km
--   T-Delivere Motor (70%)  : 4.312 + 1.848/km
--   T-Delivere Mobil (75%)  : 8.580 + 4.620/km
--   T-Food                  : Segera, tanpa tarif (is_active = false)
INSERT INTO tinulung_tariff_configurations
    (service_key, service_label, base_fare, per_km_rate, per_minute_rate,
     minimum_fare, platform_commission_percent, surge_multiplier, is_active)
VALUES
    ('t-bike',           'T-Bike (Motor)',          6160,  2640, 0,  6160, 5, 1.00, true),
    ('t-car-hemat',      'T-Car Hemat',            11440,  6160, 0, 11440, 5, 1.00, true),
    ('t-car-xl',         'T-Car XL',               13728,  7392, 0, 13728, 5, 1.00, true),
    ('t-delivere-motor', 'T-Delivere Motor',        4312,  1848, 0,  4312, 5, 1.00, true),
    ('t-delivere-mobil', 'T-Delivere Mobil',        8580,  4620, 0,  8580, 5, 1.00, true),
    ('t-food',           'T-Food (Segera)',            0,     0, 0,     0, 5, 1.00, false)
ON CONFLICT (service_key) DO UPDATE SET
    service_label               = EXCLUDED.service_label,
    base_fare                   = EXCLUDED.base_fare,
    per_km_rate                 = EXCLUDED.per_km_rate,
    per_minute_rate             = EXCLUDED.per_minute_rate,
    minimum_fare                = EXCLUDED.minimum_fare,
    platform_commission_percent = EXCLUDED.platform_commission_percent,
    surge_multiplier            = EXCLUDED.surge_multiplier,
    is_active                   = EXCLUDED.is_active,
    updated_at                  = now();

-- ----------------------------------------------------------------------------
-- 4. tinulung_drivers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_drivers (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           text,
    name              text NOT NULL,
    phone             text,
    email             text,
    status            text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
    vehicle_type      text,
    vehicle_brand     text,
    vehicle_plate     text,
    is_online         boolean NOT NULL DEFAULT false,
    last_lat          numeric(10, 7),
    last_lng          numeric(10, 7),
    last_location_at  timestamptz,
    last_idle_at      timestamptz,
    rating_avg        numeric(3, 2)
        CHECK (rating_avg IS NULL OR (rating_avg >= 0 AND rating_avg <= 5)),
    rating_count      int NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_drivers IS
    'Profil driver Tinulung. last_idle_at dipakai ranking dispatch (driver paling lama idle didahulukan).';

-- ----------------------------------------------------------------------------
-- 5. tinulung_driver_documents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_driver_documents (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id   uuid NOT NULL REFERENCES tinulung_drivers (id) ON DELETE CASCADE,
    doc_type    text NOT NULL
        CHECK (doc_type IN ('KTP', 'SIM', 'STNK', 'FOTO_KENDARAAN', 'SKCK')),
    file_url    text,
    status      text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')),
    reviewed_by text,
    reviewed_at timestamptz,
    expires_at  date,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_driver_documents IS
    'Dokumen KYC driver (KTP/SIM/STNK/foto kendaraan; SKCK opsional, tidak wajib).';

-- ----------------------------------------------------------------------------
-- 6. tinulung_dispatch_attempts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_dispatch_attempts (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id     uuid NOT NULL REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    driver_id    uuid NOT NULL REFERENCES tinulung_drivers (id) ON DELETE CASCADE,
    status       text NOT NULL DEFAULT 'OFFERED'
        CHECK (status IN ('OFFERED', 'ACCEPTED', 'REJECTED', 'TIMEOUT')),
    radius_m     int CHECK (radius_m IS NULL OR radius_m >= 0),
    offered_at   timestamptz NOT NULL DEFAULT now(),
    responded_at timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_dispatch_attempts IS
    'Setiap tawaran dispatch ke driver (offer 30 detik; tolak/timeout -> kandidat berikut; order tetap SEARCHING bila kandidat habis).';

-- ----------------------------------------------------------------------------
-- 7. tinulung_ledger_entries
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_ledger_entries (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_type      text NOT NULL,
    ref_type        text,
    ref_id          text,
    account         text NOT NULL,
    debit           int NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit          int NOT NULL DEFAULT 0 CHECK (credit >= 0),
    idempotency_key text UNIQUE,
    description     text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CHECK (NOT (debit > 0 AND credit > 0))
);
COMMENT ON TABLE tinulung_ledger_entries IS
    'Ledger double-entry (sumber kebenaran saldo). Saldo per akun = SUM(credit) - SUM(debit). Satu entri hanya satu sisi (debit ATAU credit). Akun mis. CUSTOMER_WALLET / DRIVER_PAYABLE / PLATFORM.';

-- ----------------------------------------------------------------------------
-- 8. tinulung_ratings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_ratings (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id      uuid NOT NULL REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    reviewer_id   text NOT NULL,
    reviewer_role text NOT NULL CHECK (reviewer_role IN ('CUSTOMER', 'DRIVER')),
    reviewed_id   text NOT NULL,
    stars         int NOT NULL CHECK (stars >= 1 AND stars <= 5),
    tags          text[] NOT NULL DEFAULT '{}',
    comment       text,
    tip           int NOT NULL DEFAULT 0 CHECK (tip >= 0),
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (order_id, reviewer_role)
);
COMMENT ON TABLE tinulung_ratings IS
    'Rating timbal-balik pasca-trip (1-5 + tag + komentar + tip opsional). Satu reviewer satu rating per order.';

-- ----------------------------------------------------------------------------
-- 9. tinulung_chat_messages
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_chat_messages (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id    uuid NOT NULL REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    sender_id   text NOT NULL,
    sender_role text NOT NULL CHECK (sender_role IN ('CUSTOMER', 'DRIVER')),
    receiver_id text,
    body        text NOT NULL,
    is_read     boolean NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_chat_messages IS
    'Chat driver-penumpang; hanya aktif selama order berjalan, hanya antara penumpang & driver order itu.';

-- ----------------------------------------------------------------------------
-- 10. tinulung_notifications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_notifications (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    text NOT NULL,
    title      text NOT NULL,
    body       text,
    type       text,
    ref_id     text,
    is_read    boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_notifications IS
    'Notifikasi dalam aplikasi (order, dispatch, pembayaran, SOS, dsb.).';

-- ----------------------------------------------------------------------------
-- 11. tinulung_sos_alerts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_sos_alerts (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id    uuid REFERENCES tinulung_orders (id) ON DELETE SET NULL,
    user_id     text NOT NULL,
    user_role   text,
    lat         numeric(10, 7),
    lng         numeric(10, 7),
    status      text NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'RESOLVED')),
    resolved_by text,
    resolved_at timestamptz,
    note        text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_sos_alerts IS
    'Tombol darurat (SOS) penumpang/driver; diselesaikan admin.';

-- ----------------------------------------------------------------------------
-- Indeks
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_tinulung_orders_status_created
    ON tinulung_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_orders_driver
    ON tinulung_orders (driver_id);
CREATE INDEX IF NOT EXISTS idx_tinulung_orders_customer
    ON tinulung_orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_tinulung_dispatch_attempts_order
    ON tinulung_dispatch_attempts (order_id);
-- idempotency_key sudah terindeks oleh UNIQUE constraint di atas.
CREATE INDEX IF NOT EXISTS idx_tinulung_ledger_entries_account
    ON tinulung_ledger_entries (account);
CREATE INDEX IF NOT EXISTS idx_tinulung_chat_messages_order_created
    ON tinulung_chat_messages (order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tinulung_order_state_logs_order
    ON tinulung_order_state_logs (order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tinulung_notifications_user
    ON tinulung_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_sos_alerts_status
    ON tinulung_sos_alerts (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_drivers_online_status
    ON tinulung_drivers (is_online, status);

-- ----------------------------------------------------------------------------
-- Trigger
-- ----------------------------------------------------------------------------

-- (a) updated_at
DROP TRIGGER IF EXISTS trg_tinulung_orders_updated_at ON tinulung_orders;
CREATE TRIGGER trg_tinulung_orders_updated_at
    BEFORE UPDATE ON tinulung_orders
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

DROP TRIGGER IF EXISTS trg_tinulung_tariff_configurations_updated_at ON tinulung_tariff_configurations;
CREATE TRIGGER trg_tinulung_tariff_configurations_updated_at
    BEFORE UPDATE ON tinulung_tariff_configurations
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

DROP TRIGGER IF EXISTS trg_tinulung_drivers_updated_at ON tinulung_drivers;
CREATE TRIGGER trg_tinulung_drivers_updated_at
    BEFORE UPDATE ON tinulung_drivers
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

DROP TRIGGER IF EXISTS trg_tinulung_driver_documents_updated_at ON tinulung_driver_documents;
CREATE TRIGGER trg_tinulung_driver_documents_updated_at
    BEFORE UPDATE ON tinulung_driver_documents
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

DROP TRIGGER IF EXISTS trg_tinulung_sos_alerts_updated_at ON tinulung_sos_alerts;
CREATE TRIGGER trg_tinulung_sos_alerts_updated_at
    BEFORE UPDATE ON tinulung_sos_alerts
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

-- (b) validasi transisi status order
DROP TRIGGER IF EXISTS trg_tinulung_orders_validate_status ON tinulung_orders;
CREATE TRIGGER trg_tinulung_orders_validate_status
    BEFORE UPDATE OF status ON tinulung_orders
    FOR EACH ROW EXECUTE FUNCTION tinulung_validate_order_status_transition();

-- (c) log otomatis perubahan status (saat dibuat + setiap transisi)
DROP TRIGGER IF EXISTS trg_tinulung_orders_log_status_insert ON tinulung_orders;
CREATE TRIGGER trg_tinulung_orders_log_status_insert
    AFTER INSERT ON tinulung_orders
    FOR EACH ROW EXECUTE FUNCTION tinulung_log_order_status_change();

DROP TRIGGER IF EXISTS trg_tinulung_orders_log_status_update ON tinulung_orders;
CREATE TRIGGER trg_tinulung_orders_log_status_update
    AFTER UPDATE OF status ON tinulung_orders
    FOR EACH ROW EXECUTE FUNCTION tinulung_log_order_status_change();

-- ============================================================================
-- Akhir migrasi 001
-- ============================================================================
