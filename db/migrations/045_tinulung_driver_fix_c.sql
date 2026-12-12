-- 045 — Perbaikan bug T Driver klaster C (12 Des 2026): poin 7 + 11-server.
-- HARUS diterapkan SEBELUM deploy kode klaster C supaya:
--  1. driver-cancel bisa mengembalikan order ASSIGNED/ARRIVED -> SEARCHING
--     (dicari driver lain), dan
--  2. fake-order bisa mengakhiri trip IN_TRIP -> CANCELLED.
-- Kode punya fallback jujur bila migrasi ini belum jalan (driver-cancel
-- membatalkan + refund; fake-order melaporkan order_ended=false), tapi
-- perilaku penuhnya butuh migrasi ini.

-- 1. Validasi transisi status (CREATE OR REPLACE — definisi migrasi 012
--    ditambah dua jalur sempit):
--    - ASSIGNED/ARRIVED -> SEARCHING HANYA bila driver_id dikosongkan
--      (driver membatalkan sebelum IN_TRIP, order dicari driver lain).
--    - IN_TRIP -> CANCELLED HANYA bila cancel_reason = 'FAKE_ORDER'
--      (laporan fake-order mengakhiri trip). Pembatalan biasa dari
--      IN_TRIP tetap ilegal.
CREATE OR REPLACE FUNCTION tinulung_validate_order_status_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
        RETURN NEW;
    END IF;

    IF NOT (
        (OLD.status = 'SCHEDULED' AND NEW.status IN ('SEARCHING', 'CANCELLED')) OR
        (OLD.status = 'SEARCHING' AND NEW.status IN ('ASSIGNED', 'CANCELLED')) OR
        (OLD.status = 'ASSIGNED'  AND NEW.status IN ('ARRIVED', 'CANCELLED')) OR
        (OLD.status = 'ARRIVED'   AND NEW.status IN ('IN_TRIP', 'CANCELLED')) OR
        (OLD.status IN ('ASSIGNED', 'ARRIVED')
            AND NEW.status = 'SEARCHING' AND NEW.driver_id IS NULL) OR
        (OLD.status = 'IN_TRIP'   AND NEW.status = 'COMPLETED') OR
        (OLD.status = 'IN_TRIP'   AND NEW.status = 'CANCELLED'
            AND NEW.cancel_reason = 'FAKE_ORDER')
    ) THEN
        RAISE EXCEPTION 'Transisi status order ilegal: % -> % (order %)',
            OLD.status, NEW.status, OLD.id
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;

-- 2. Satu driver = maksimal satu trip aktif (ASSIGNED/ARRIVED/IN_TRIP).
--    Jaring pengaman level DB untuk accept bersamaan; jalur utama tetap
--    lock baris driver + periksa ulang kelayakan di endpoint respond.
--    Bila data lama melanggar (driver dengan 2 trip aktif), indeks ini
--    GAGAL dibuat — bersihkan dulu trip ganda itu, lalu jalankan ulang.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_orders_one_active_trip_per_driver
    ON tinulung_orders (driver_id)
    WHERE driver_id IS NOT NULL
      AND status IN ('ASSIGNED', 'ARRIVED', 'IN_TRIP');

-- 3. Satu order = maksimal satu tawaran OFFERED yang menggantung.
--    Dispatch memang menawarkan satu kandidat pada satu waktu; indeks
--    ini mencegah dua panggilan dispatch bersamaan membuat dua tawaran.
--    Tawaran OFFERED kedaluwarsa lama yang menumpuk untuk order yang
--    sama akan membuat indeks ini gagal — tandai TIMEOUT dulu.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_attempts_one_offered_per_order
    ON tinulung_dispatch_attempts (order_id)
    WHERE status = 'OFFERED';
