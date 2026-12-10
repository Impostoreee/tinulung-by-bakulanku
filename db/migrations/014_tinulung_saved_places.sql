-- ============================================================================
-- Tinulung by Bakulanku — 014: Alamat tersimpan pelanggan
-- ----------------------------------------------------------------------------
-- Alamat tersimpan (favorit) milik pelanggan: rumah, kantor, toko, dan
-- sejenisnya — dipakai saat memilih titik jemput/tujuan agar tidak
-- mengetik alamat yang sama berulang kali.
--   * type: 'PERSONAL' (rumah/pribadi) atau 'BUSINESS' (kantor/toko).
--   * lat/lng opsional (bila pelanggan memilih dari peta); category
--     opsional, mis. 'Rumah', 'Kantor', 'Toko'.
--   * user_id = tinulung_users.id (uuid sebagai text, pola yang sama
--     dengan tinulung_point_entries, migrasi 013). Anti-IDOR dijaga di
--     route API: setiap query selalu menyaring user_id = pengguna sesi.
-- Daftar mulai KOSONG — migrasi ini tidak mengarang/men-seed alamat
-- apa pun; pelanggan menambahkan alamatnya sendiri lewat API.
-- Idempotent: aman dijalankan ulang (IF NOT EXISTS).
-- Target: Postgres 18, database `bakulan` (VPS 151.244.239.236).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- tinulung_saved_places
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_saved_places (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    text NOT NULL,
    type       text NOT NULL DEFAULT 'PERSONAL'
        CHECK (type IN ('PERSONAL', 'BUSINESS')),
    name       text NOT NULL,
    address    text NOT NULL,
    lat        double precision,
    lng        double precision,
    category   text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_saved_places IS
    'Alamat tersimpan pelanggan (favorit). type PERSONAL/BUSINESS. lat/lng dan category opsional. Daftar mulai kosong; alamat ditambah pelanggan sendiri lewat API.';

-- ----------------------------------------------------------------------------
-- Indeks
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_tinulung_saved_places_user_created
    ON tinulung_saved_places (user_id, created_at DESC);

-- ============================================================================
-- Akhir migrasi 014
-- ============================================================================
