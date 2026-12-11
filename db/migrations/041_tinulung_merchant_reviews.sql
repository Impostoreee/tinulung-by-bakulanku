-- 041 — T Merchant Batch F Fase 3: ulasan warung T-Food (11 Des 2026).
-- Pelanggan memberi bintang 1-5 + komentar untuk WARUNG pada order
-- T-Food yang COMPLETED (satu ulasan per order, tidak bisa diubah
-- sesudah terkirim — sama seperti rating driver). Warung (MANAGER+,
-- izin reviews.reply) membalas SATU kali per ulasan. Admin bisa
-- menyembunyikan ulasan dan/atau balasan yang melanggar (alasan
-- wajib); yang tersembunyi tidak tampil ke publik/merchant dan
-- tidak dihitung rata-rata bintang warung.
--
-- Tabel TERPISAH dari tinulung_ratings (rating driver) supaya alur
-- rating + tip driver tidak tersentuh sama sekali: satu order
-- T-Food boleh punya rating driver DAN ulasan warung sekaligus.
--
-- Keputusan fase ini:
--   * STAFF boleh MELIHAT ulasan outletnya (izin reviews.view),
--     hanya MANAGER+ yang membalas (reviews.reply).
--   * Ulasan tersembunyi admin: merchant hanya melihat tanda
--     "disembunyikan admin" tanpa isi/bintang/alasan; publik tidak
--     melihat apa pun. Balasan tersembunyi: ulasan tetap tampil,
--     balasannya yang hilang (merchant melihat tandanya saja).
--   * Nama pelanggan yang tampil ke publik/merchant tersamar
--     (nama depan + inisial, di app/lib/tinulung-merchant-reviews.js);
--     HP/email tidak pernah dikirim ke merchant/publik.
--   * Rata-rata bintang warung dihitung dari ulasan asli yang tidak
--     tersembunyi saja; tanpa ulasan = tanpa bintang (NULL), tidak
--     ada angka karangan. Tidak ada kolom agregat di merchant —
--     rata-rata dihitung dari tabel ini saat dibaca.
-- Laporan penjualan merchant (fase ini juga) TIDAK butuh tabel baru:
-- agregasi server dari snapshot order fase 2 (merchant_food_total
-- sesudah diskon, merchant_food_total_before_discount,
-- merchant_discount_amount, komisi, bersih) + ledger.
--
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS / DROP CONSTRAINT
-- IF EXISTS / DROP TRIGGER IF EXISTS).
-- BELUM diterapkan ke VPS; terapkan dulu (sesudah 034-040) sebelum
-- deploy kode Batch F Fase 3.
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.

-- ----------------------------------------------------------------------------
-- 1. Ulasan warung per order T-Food
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_merchant_reviews (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Satu ulasan warung per order (unik). Order terhapus -> ulasan
    -- ikut terhapus (tidak ada ulasan yatim).
    order_id         uuid NOT NULL UNIQUE
        REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    merchant_id      uuid NOT NULL
        REFERENCES tinulung_food_merchants (id) ON DELETE CASCADE,
    -- Pelanggan penulis ulasan (tinulung_users). Akun terhapus ->
    -- ulasan tetap ada tanpa penulis (nama tampil tersamar generik).
    customer_user_id uuid
        REFERENCES tinulung_users (id) ON DELETE SET NULL,
    stars            int NOT NULL CHECK (stars BETWEEN 1 AND 5),
    comment          text
        CHECK (comment IS NULL OR char_length(comment) <= 1000),
    -- Balasan warung: SATU kali (reply terisi = terkunci, ditegakkan
    -- UPDATE ... WHERE reply IS NULL di API; tidak bisa diubah).
    reply            text
        CHECK (reply IS NULL OR char_length(btrim(reply)) BETWEEN 1 AND 1000),
    replied_at       timestamptz,
    replied_by       uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    -- Moderasi admin atas ULASAN: hidden_at terisi = tersembunyi
    -- dari publik + merchant (isi tidak dikirim) dan keluar dari
    -- rata-rata. Alasan wajib saat menyembunyikan.
    hidden_at        timestamptz,
    hidden_by        uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    hidden_reason    text
        CHECK (hidden_reason IS NULL OR char_length(hidden_reason) <= 500),
    -- Moderasi admin atas BALASAN warung saja (ulasan tetap tampil).
    reply_hidden_at     timestamptz,
    reply_hidden_by     uuid REFERENCES tinulung_users (id) ON DELETE SET NULL,
    reply_hidden_reason text
        CHECK (reply_hidden_reason IS NULL
               OR char_length(reply_hidden_reason) <= 500),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CHECK ((reply IS NULL) = (replied_at IS NULL)),
    CHECK (hidden_at IS NULL
           OR (hidden_reason IS NOT NULL
               AND char_length(btrim(hidden_reason)) > 0)),
    CHECK (reply_hidden_at IS NULL
           OR (reply IS NOT NULL
               AND reply_hidden_reason IS NOT NULL
               AND char_length(btrim(reply_hidden_reason)) > 0))
);

-- Daftar ulasan publik/merchant satu outlet, terbaru dulu.
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_reviews_merchant
    ON tinulung_merchant_reviews (merchant_id, created_at DESC);
-- Rata-rata bintang: hanya ulasan tidak tersembunyi.
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_reviews_visible
    ON tinulung_merchant_reviews (merchant_id)
    WHERE hidden_at IS NULL;
-- Antrean moderasi admin (terbaru dulu + yang tersembunyi).
CREATE INDEX IF NOT EXISTS idx_tinulung_merchant_reviews_hidden
    ON tinulung_merchant_reviews (hidden_at)
    WHERE hidden_at IS NOT NULL OR reply_hidden_at IS NOT NULL;

DROP TRIGGER IF EXISTS trg_tinulung_merchant_reviews_updated_at
    ON tinulung_merchant_reviews;
CREATE TRIGGER trg_tinulung_merchant_reviews_updated_at
    BEFORE UPDATE ON tinulung_merchant_reviews
    FOR EACH ROW EXECUTE FUNCTION tinulung_set_updated_at();

COMMENT ON TABLE tinulung_merchant_reviews IS
    'Ulasan warung T-Food (Batch F Fase 3): bintang 1-5 + komentar pelanggan per order COMPLETED, satu per order, tidak bisa diubah. Terpisah dari tinulung_ratings (rating driver) — order T-Food boleh punya keduanya. Balasan warung satu kali (MANAGER+). Admin menyembunyikan ulasan/balasan melanggar dengan alasan wajib; tersembunyi tidak tampil publik/merchant dan tidak dihitung rata-rata.';
COMMENT ON COLUMN tinulung_merchant_reviews.order_id IS
    'Order T-Food yang diulas. UNIQUE = satu ulasan warung per order; kirim kedua ditolak 409.';
COMMENT ON COLUMN tinulung_merchant_reviews.customer_user_id IS
    'Pelanggan penulis ulasan. Ke publik/merchant hanya nama tersamar yang dikirim, tanpa HP/email.';
COMMENT ON COLUMN tinulung_merchant_reviews.reply IS
    'Balasan warung (MANAGER+), satu kali dan tidak bisa diubah sesudah terkirim. NULL = belum dibalas.';
COMMENT ON COLUMN tinulung_merchant_reviews.hidden_at IS
    'Waktu admin menyembunyikan ulasan. Terisi = tidak tampil ke publik, merchant hanya melihat tanda disembunyikan admin tanpa isi, dan tidak dihitung rata-rata bintang.';
COMMENT ON COLUMN tinulung_merchant_reviews.reply_hidden_at IS
    'Waktu admin menyembunyikan balasan warung saja. Ulasan pelanggan tetap tampil; balasan tidak tampil ke publik/merchant.';

-- ============================================================================
-- Akhir migrasi 041
-- ============================================================================
