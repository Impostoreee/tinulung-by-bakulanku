-- 032 — Bagi lokasi perjalanan (ITEM 7, 11 Des 2026).
-- Tautan publik /lacak/<token> supaya pelanggan bisa membagikan posisi
-- driver + status trip aktif ke keluarga/teman TANPA login.
--
-- Pola token mengikuti migrasi 007 (tinulung_password_reset_tokens):
-- token acak 32 byte (crypto.randomBytes(32).toString("base64url"));
-- yang disimpan HANYA HASH SHA-256-nya (token_hash) — token mentah
-- tidak pernah tersimpan di DB / log, dan hanya diberikan SEKALI ke
-- pemilik order saat tautan dibuat. Siapa pun yang memegang tautan
-- bisa melihat trip itu, jadi tautan = kredensial: hanya pemilik order
-- yang boleh membuatnya, dan pemilik bisa mencabutnya kapan saja.
--
-- Aturan pakai:
--   - dibuat hanya saat trip aktif (ASSIGNED / ARRIVED / IN_TRIP);
--   - satu tautan aktif per order (tautan lama dicabut saat tautan baru
--     dibuat — route share menandai revoked_at tautan lama);
--   - kedaluwarsa 24 jam sejak dibuat (expires_at) — tautan lama tidak
--     hidup selamanya bila pemilik lupa mencabut;
--   - dicabut (revoked_at) -> /lacak menolak; trip selesai/batal ->
--     /lacak hanya menampilkan status akhir, tanpa posisi live.
-- Halaman publik TIDAK PERNAH menampilkan nomor HP siapa pun, nama
-- lengkap driver (nama depan saja), chat, atau tombol telepon.
--
-- BELUM diterapkan ke VPS; terapkan dulu sebelum deploy kode ini
-- (pola migrasi 019: terapkan, baru push/deploy).
CREATE TABLE IF NOT EXISTS tinulung_trip_shares (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id    uuid NOT NULL REFERENCES tinulung_orders (id) ON DELETE CASCADE,
    token_hash  text NOT NULL UNIQUE,
    revoked_at  timestamptz,
    expires_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tinulung_trip_shares_order
    ON tinulung_trip_shares (order_id, created_at DESC);

COMMENT ON TABLE tinulung_trip_shares IS
  'Tautan bagi lokasi perjalanan (/lacak/<token>). Hanya HASH SHA-256 token yang disimpan; token mentah hanya diberikan sekali ke pemilik order saat dibuat. Satu tautan aktif per order; kedaluwarsa 24 jam; dicabut via revoked_at. Trip selesai/batal -> halaman publik hanya menampilkan status akhir tanpa posisi live.';
