-- ============================================================================
-- 018 — Foto bukti ambil + terima untuk layanan antar/belanja/makanan
-- ============================================================================
-- Perintah Andrea 11 Des 2026: setiap order layanan T-Delivere, T-Shop,
-- T-Mart, dan T-Food, driver WAJIB mengunggah:
--   * foto pesanan diambil (PICKUP) — saat mengambil pesanan/barang;
--   * foto pesanan telah diterima yang bersangkutan (DELIVERY) — saat
--     pesanan diterima penerima.
-- Penegakan ada di kode (PATCH /orders/[id]): transisi ke IN_TRIP
-- (mulai perjalanan) ditolak bila foto PICKUP belum ada; transisi ke
-- COMPLETED (selesai) ditolak bila foto DELIVERY belum ada — hanya
-- untuk keempat layanan itu (layanan penumpang T-Bike/T-Car tidak
-- wajib foto).
--
-- Penyimpanan mengikuti pola dokumen driver (migrasi 004): isi file
-- sebagai bytea di tabel *_files, dibaca HANYA lewat route /file yang
-- memeriksa sesi (admin / driver yang ditugaskan / pelanggan pemilik
-- order). Tidak ada URL publik.
-- Satu foto per (order, jenis): upload ulang menimpa foto lama (upsert)
-- supaya driver bisa memperbaiki foto yang buram/salah.
-- Aman diulang (idempotent): CREATE TABLE IF NOT EXISTS.
-- ============================================================================

CREATE TABLE IF NOT EXISTS tinulung_order_photos (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        uuid NOT NULL REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    driver_id       uuid REFERENCES tinulung_drivers (id) ON DELETE SET NULL,
    photo_type      text NOT NULL
        CHECK (photo_type IN ('PICKUP', 'DELIVERY')),
    file_name       text,
    mime_type       text,
    file_size_bytes int CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (order_id, photo_type)
);
COMMENT ON TABLE tinulung_order_photos IS
    'Foto bukti order layanan antar/belanja/makanan: PICKUP = pesanan diambil driver, DELIVERY = pesanan diterima penerima. Wajib untuk T-Delivere/T-Shop/T-Mart/T-Food (ditegakkan di PATCH order). Satu foto per (order, jenis); upload ulang menimpa.';

CREATE INDEX IF NOT EXISTS tinulung_order_photos_order_idx
    ON tinulung_order_photos (order_id);

CREATE TABLE IF NOT EXISTS tinulung_order_photo_files (
    photo_id        uuid PRIMARY KEY REFERENCES tinulung_order_photos (id) ON DELETE CASCADE,
    file_name       text NOT NULL,
    mime_type       text NOT NULL,
    file_size_bytes int NOT NULL CHECK (file_size_bytes >= 0),
    data            bytea NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_order_photo_files IS
    'Isi file foto bukti order (bytea). HANYA dibaca lewat route /file (sesi admin / driver yang ditugaskan / pelanggan pemilik order); tidak ada URL publik.';

-- ============================================================================
-- Akhir migrasi 018
-- ============================================================================
