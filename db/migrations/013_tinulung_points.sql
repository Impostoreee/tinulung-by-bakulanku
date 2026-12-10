-- ============================================================================
-- Tinulung by Bakulanku — 013: Sistem poin pelanggan
-- ----------------------------------------------------------------------------
-- Aturan poin (ditiru dari toko Bakulanku, diputuskan 10 Des 2026):
--   * Daftar akun baru          : +100 poin (SIGNUP, sekali per akun).
--   * Belanja (order COMPLETED) : +1 poin per Rp1.000 total tarif
--                                 (floor(total_fare / 1000); 0 = tanpa entri).
--   * Tukar poin ke Saldo       : 100 poin = Rp1.000 (min. 100,
--                                 kelipatan 100).
-- Tabel mengikuti pola ledger uang (migrasi 001, tinulung_ledger_entries):
--   * points bertanda (+dapat / -tukar); saldo otoritatif = SUM(points).
--   * balance_after = snapshot saldo poin setelah entri ini (dihitung
--     aplikasi di dalam transaksi yang sama, setelah kunci baris user).
--   * idempotency_key UNIQUE: pemberian/penukaran yang sama tidak
--     tercatat dua kali (replay aman).
-- Akun yang sudah ada SEBELUM migrasi ini live TIDAK mendapat bonus
-- daftar retroaktif — bonus hanya untuk akun baru (lihat
-- tinulung-auth.js: trik xmax = 0 di RETURNING).
-- Idempotent: aman dijalankan ulang (IF NOT EXISTS / ON CONFLICT).
-- Target: Postgres 18, database `bakulan` (VPS 151.244.239.236).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- tinulung_point_entries
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_point_entries (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         text NOT NULL,
    entry_type      text NOT NULL
        CHECK (entry_type IN ('SIGNUP', 'EARN', 'REDEEM')),
    ref_type        text,
    ref_id          text,
    points          int NOT NULL CHECK (points <> 0),
    balance_after   int NOT NULL CHECK (balance_after >= 0),
    idempotency_key text UNIQUE,
    description     text,
    created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_point_entries IS
    'Entri poin pelanggan (SIGNUP/EARN/REDEEM). Saldo poin per user = SUM(points). balance_after = snapshot saldo setelah entri ini. Satu entri hanya satu arah (+dapat / -tukar).';

-- ----------------------------------------------------------------------------
-- Indeks
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_tinulung_point_entries_user_created
    ON tinulung_point_entries (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_point_entries_ref
    ON tinulung_point_entries (ref_type, ref_id);

-- ============================================================================
-- Akhir migrasi 013
-- ============================================================================
