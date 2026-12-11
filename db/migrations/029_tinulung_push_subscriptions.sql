-- 029_tinulung_push_subscriptions.sql
-- Notifikasi push (Web Push / VAPID) untuk tawaran order baru ke driver
-- (11 Des 2026, Paket 3): polling 5 detik + Pusher hanya jalan saat
-- aplikasi terbuka; push browser inilah yang membangunkan driver saat
-- aplikasi tertutup. Satu baris per langganan browser (endpoint unik —
-- satu driver boleh punya beberapa perangkat/browser).
-- Endpoint + kunci (p256dh/auth) berasal dari Push API browser dan
-- HANYA dipakai untuk mengirim push tawaran order ke driver itu
-- sendiri; tidak ada data pelanggan lain di sini. Kunci VAPID (publik
-- + privat) TIDAK disimpan di DB — keduanya env Vercel
-- (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT).
-- Pengiriman best-effort: endpoint kedaluwarsa (410/404 dari push
-- service) dihapus saat pengiriman, bukan saat subscribe.
CREATE TABLE IF NOT EXISTS tinulung_push_subscriptions (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id         uuid NOT NULL REFERENCES tinulung_drivers (id) ON DELETE CASCADE,
    endpoint          text NOT NULL UNIQUE,
    p256dh            text NOT NULL,
    auth              text NOT NULL,
    user_agent        text,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    last_used_at      timestamptz
);
CREATE INDEX IF NOT EXISTS tinulung_push_subscriptions_driver_idx
    ON tinulung_push_subscriptions (driver_id);
