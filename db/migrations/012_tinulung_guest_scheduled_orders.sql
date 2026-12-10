-- 012_tinulung_guest_scheduled_orders.sql — order untuk orang lain (guest)
-- + order terjadwal (alur bertahap gaya Uber, DIPUTUSKAN 10 Des 2026).
--
-- 1. Kolom guest: nama + nomor HP penumpang yang sebenarnya (bukan pemilik
--    akun). Disimpan apa adanya (trim di aplikasi); nomor termasker di
--    respons API seperti customer_phone (lihat serializeOrder).
-- 2. Kolom scheduled_at: waktu penjemputan yang diinginkan. Order dibuat
--    dengan status 'SCHEDULED' (bukan SEARCHING) dan baru dicarikan driver
--    setelah diaktifkan (POST /api/tinulung/orders/activate-scheduled)
--    saat waktunya tiba. Dispatch MENOLAK order SCHEDULED karena hanya
--    menerima SEARCHING — perilaku itu dipertahankan, tidak diubah.
-- 3. Status baru 'SCHEDULED': hanya boleh ke SEARCHING (aktivasi) atau
--    CANCELLED (batal sebelum aktif). Transisi lain tetap seperti semula.
-- 4. Indeks parsial untuk pencarian order terjadwal yang jatuh tempo
--    (dipakai endpoint aktivasi: status='SCHEDULED' AND scheduled_at<=now()).
-- Tarif, rumus, komisi 5% (driver 95%), dan surge 1.00 TIDAK DIUBAH.
-- Idempotent: aman dijalankan ulang.
-- CATATAN: migrasi ini BELUM dijalankan ke VPS — jalankan manual setelah
-- disetujui Andrea, lalu deploy kode yang memakai kolom/status baru ini.

-- 1. Kolom baru: guest + jadwal.
ALTER TABLE tinulung_orders
    ADD COLUMN IF NOT EXISTS guest_name text,
    ADD COLUMN IF NOT EXISTS guest_phone text,
    ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;

COMMENT ON COLUMN tinulung_orders.guest_name IS
    'Nama penumpang bila order dibuat untuk orang lain (guest); null bila untuk diri sendiri.';
COMMENT ON COLUMN tinulung_orders.guest_phone IS
    'Nomor HP penumpang guest (disimpan apa adanya, trim); termasker di respons API.';
COMMENT ON COLUMN tinulung_orders.scheduled_at IS
    'Waktu penjemputan yang diinginkan (order terjadwal); null = order langsung (SEARCHING).';

-- 2. Guest harus berpasangan: keduanya null atau keduanya terisi.
--    (Aplikasi juga memvalidasi ini; CHECK ini jaring pengaman di DB.)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'tinulung_orders'::regclass
          AND conname = 'tinulung_orders_guest_pair_check'
    ) THEN
        ALTER TABLE tinulung_orders
            ADD CONSTRAINT tinulung_orders_guest_pair_check
            CHECK ((guest_name IS NULL) = (guest_phone IS NULL));
    END IF;
END $$;

-- 3. Order terjadwal wajib punya scheduled_at.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'tinulung_orders'::regclass
          AND conname = 'tinulung_orders_scheduled_at_check'
    ) THEN
        ALTER TABLE tinulung_orders
            ADD CONSTRAINT tinulung_orders_scheduled_at_check
            CHECK (status <> 'SCHEDULED' OR scheduled_at IS NOT NULL);
    END IF;
END $$;

-- 4. Perluas CHECK status: tambah 'SCHEDULED'. Hapus CHECK lama
--    berdasarkan nama (tinulung_orders_status_check, dari CHECK inline
--    migrasi 001), lalu pasang CHECK baru; idempotent (tidak menambah
--    bila CHECK yang baru sudah ada).
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'tinulung_orders'::regclass
          AND conname = 'tinulung_orders_status_check'
          AND pg_get_constraintdef(oid) LIKE '%SCHEDULED%'
    ) THEN
        ALTER TABLE tinulung_orders DROP CONSTRAINT IF EXISTS tinulung_orders_status_check;
        ALTER TABLE tinulung_orders
            ADD CONSTRAINT tinulung_orders_status_check
            CHECK (status IN ('SEARCHING', 'SCHEDULED', 'ASSIGNED', 'ARRIVED',
                              'IN_TRIP', 'COMPLETED', 'CANCELLED'));
    END IF;
END $$;

-- 5. Validasi transisi status (CREATE OR REPLACE — definisi baru
--    menggantikan migrasi 001; trigger yang memakainya tidak berubah).
--    Alur legal: SCHEDULED -> SEARCHING (aktivasi) / CANCELLED (batal
--    sebelum aktif); SEARCHING -> ASSIGNED -> ARRIVED -> IN_TRIP ->
--    COMPLETED; CANCELLED hanya dari SCHEDULED / SEARCHING / ASSIGNED /
--    ARRIVED. COMPLETED dan CANCELLED adalah status akhir.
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
        (OLD.status = 'IN_TRIP'   AND NEW.status = 'COMPLETED')
    ) THEN
        RAISE EXCEPTION 'Transisi status order ilegal: % -> % (order %)',
            OLD.status, NEW.status, OLD.id
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;

-- 6. Indeks parsial: order terjadwal yang jatuh tempo, diurutkan waktu.
--    Dipakai aktivasi (WHERE status = 'SCHEDULED' AND scheduled_at <= now()).
CREATE INDEX IF NOT EXISTS idx_tinulung_orders_scheduled_due
    ON tinulung_orders (scheduled_at)
    WHERE status = 'SCHEDULED';
