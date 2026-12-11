-- 038 — T Merchant Batch E: pencairan otomatis merchant H+1 (11 Des 2026).
-- Keputusan Andrea: pencairan merchant TIDAK pakai permintaan/tarik
-- saldo manual. Setiap hari pukul 04.00 WIB cron
-- (/api/tinulung/cron/merchant-payouts, Bearer TINULUNG_CRON_SECRET,
-- dijadwalkan eksternal — repo tidak punya vercel.json) membuat satu
-- baris payout PENDING per merchant untuk periode s.d. kemarin
-- (Asia/Jakarta) bila saldo bersih yang belum terjadwal mencapai
-- minimum Rp10.000 (kumulatif: saldo di bawah minimum ditahan dan
-- ikut periode berikutnya). Andrea mentransfer manual ke rekening
-- snapshot di baris ini, lalu menandai PAID di admin; saldo ledger
-- MERCHANT_PAYABLE:<merchant_id> baru didebit saat PAID (ref_type
-- PAYOUT, idempotency merchant-payout:<id>:paid). FAILED = transfer
-- gagal (alasan wajib), tanpa debit, jumlahnya tersedia lagi untuk
-- dibuatkan payout baru pada generate berikutnya.
-- Sumber hak merchant: kredit ledger MERCHANT_PAYABLE:<merchant_id>
-- ref_type PAYMENT (order Saldo COMPLETED, Batch D). Order Tunai
-- tidak pernah dikredit (driver menalangi bersih di warung) sehingga
-- tidak masuk pencairan; QRIS belum terkredit sampai QRIS live.
-- Merchant SUSPENDED tetap dicairkan (haknya tidak hangus);
-- PENDING/REJECTED tidak dibuatkan payout. Rekening tidak lengkap
-- (bank_name/account_number/account_holder kosong) dilewati dan
-- dilaporkan ke admin, tidak dibuatkan baris.
--
-- Anti-dobel berlapis:
--   1. Generate berjalan dalam transaksi dan mengunci baris merchant
--      (SELECT ... FOR UPDATE) sebelum menghitung + insert, jadi dua
--      cron bersamaan untuk merchant yang sama terserialisasi.
--   2. Jumlah payout = eligible s.d. cutoff - SUM payout PENDING/PAID
--      merchant (semua periode), jadi generate ulang tidak membuat
--      payout kedua untuk uang yang sama.
--   3. Unique index parsial di bawah: paling banyak satu payout
--      PENDING/PAID per (merchant_id, period_end_date). Baris FAILED
--      tidak ikut indeks sehingga boleh dibuat ulang untuk periode
--      yang sama. Insert memakai ON CONFLICT ... DO NOTHING dengan
--      predikat yang sama persis.
-- period_start_date = hari sesudah period_end payout PENDING/PAID
-- terakhir (atau tanggal kredit eligible paling awal bila belum
-- pernah ada payout), supaya statement periode ini mencakup saldo
-- tertahan kumulatif di bawah minimum dari hari-hari sebelumnya.
-- Rekening di baris ini adalah SNAPSHOT saat payout dibuat: perubahan
-- rekening merchant sesudahnya tidak mengubah tujuan transfer payout
-- yang sudah terjadwal. Nomor rekening penuh hanya tampil ke admin;
-- merchant melihat versi tersamar (****1234).
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS).
-- BELUM diterapkan ke VPS; terapkan dulu (sesudah 034+035+036+037)
-- sebelum deploy kode Batch E.
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

CREATE TABLE IF NOT EXISTS tinulung_merchant_payouts (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id       uuid NOT NULL
        REFERENCES tinulung_food_merchants (id) ON DELETE CASCADE,
    period_start_date date NOT NULL,
    period_end_date   date NOT NULL,
    amount            bigint NOT NULL CHECK (amount > 0),
    status            text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PAID', 'FAILED')),
    -- Snapshot rekening tujuan saat payout dibuat (wajib lengkap;
    -- payout tidak dibuat bila rekening merchant belum lengkap).
    bank_name         text NOT NULL,
    account_number    text NOT NULL,
    account_holder    text NOT NULL,
    source            text NOT NULL DEFAULT 'CRON'
        CHECK (source IN ('CRON', 'MANUAL')),
    admin_note        text,
    failure_reason    text,
    created_at        timestamptz NOT NULL DEFAULT now(),
    paid_at           timestamptz,
    paid_by           uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    reviewed_at       timestamptz,
    reviewed_by       uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    CHECK (period_start_date <= period_end_date),
    CHECK (status <> 'PAID' OR paid_at IS NOT NULL),
    CHECK (status <> 'FAILED' OR failure_reason IS NOT NULL)
);

-- Daftar payout satu merchant, terbaru dulu (portal merchant).
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_payouts_merchant
    ON tinulung_merchant_payouts (merchant_id, period_end_date DESC, created_at DESC);
-- Antrean admin per status + periode.
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_payouts_status
    ON tinulung_merchant_payouts (status, period_end_date DESC, created_at DESC);
-- Anti-dobel: satu payout PENDING/PAID per merchant per period_end.
-- FAILED sengaja di luar indeks supaya periode yang gagal transfer
-- bisa dibuatkan payout pengganti.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_merchant_payouts_one_active_period
    ON tinulung_merchant_payouts (merchant_id, period_end_date)
    WHERE status IN ('PENDING', 'PAID');

COMMENT ON TABLE tinulung_merchant_payouts IS
    'Pencairan otomatis merchant T-Food H+1 (Batch E): cron 04.00 WIB membuat payout PENDING untuk periode s.d. kemarin (Asia/Jakarta) bila saldo bersih belum terjadwal >= Rp10.000 kumulatif. Transfer manual oleh admin; ledger MERCHANT_PAYABLE:<merchant_id> didebit hanya saat PAID (ref_type PAYOUT, idempotency merchant-payout:<id>:paid). FAILED tanpa debit, jumlah tersedia lagi.';
COMMENT ON COLUMN tinulung_merchant_payouts.period_start_date IS
    'Awal periode statement: hari sesudah period_end payout PENDING/PAID terakhir, atau tanggal kredit eligible paling awal. Mencakup saldo tertahan kumulatif di bawah minimum.';
COMMENT ON COLUMN tinulung_merchant_payouts.period_end_date IS
    'Akhir periode (tanggal Asia/Jakarta, inklusif). Cutoff eligible = awal hari period_end+1 Asia/Jakarta (eksklusif).';
COMMENT ON COLUMN tinulung_merchant_payouts.amount IS
    'Jumlah pencairan (Rp) = eligible ledger MERCHANT_PAYABLE ref_type PAYMENT s.d. cutoff dikurangi SUM payout PENDING/PAID merchant semua periode.';
COMMENT ON COLUMN tinulung_merchant_payouts.account_number IS
    'Snapshot nomor rekening tujuan saat payout dibuat. HANYA ditampilkan penuh ke admin; merchant melihat versi tersamar (****1234).';
COMMENT ON COLUMN tinulung_merchant_payouts.source IS
    'CRON = dibuat cron harian 04.00 WIB; MANUAL = dibuat admin lewat tombol generate (tanggal s.d. kemarin).';
COMMENT ON COLUMN tinulung_merchant_payouts.failure_reason IS
    'Alasan transfer gagal (wajib min. 3 karakter saat admin menandai FAILED). Tanpa debit ledger; jumlah tersedia lagi.';

-- ============================================================================
-- Akhir migrasi 038
-- ============================================================================
