-- 044 — Anti fake-order (keputusan Andrea 11 Des 2026 23:56 WIB).
-- Tinulung tidak menanggung order palsu; driver melaporkan fake
-- order dan akun pelanggan pelaku diblokir OTOMATIS, termasuk id
-- perangkat + fingerprint + IP-nya supaya tidak bisa daftar ulang.
-- IP saja TIDAK menolak pendaftaran (NAT bersama operator seluler);
-- penolakan hanya bila device_id ATAU fingerprint cocok.
ALTER TABLE tinulung_users
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz,
  ADD COLUMN IF NOT EXISTS blocked_reason text;

CREATE TABLE IF NOT EXISTS tinulung_device_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES tinulung_users(id) ON DELETE SET NULL,
  order_id uuid,
  device_id text,
  fingerprint text,
  ip_address text,
  context text NOT NULL DEFAULT 'login',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_device_signals_user ON tinulung_device_signals(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_device_signals_device ON tinulung_device_signals(device_id) WHERE device_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_device_signals_order ON tinulung_device_signals(order_id) WHERE order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS tinulung_fake_order_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  driver_id uuid NOT NULL,
  customer_id uuid NOT NULL REFERENCES tinulung_users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('UNREACHABLE','ADDRESS_NOT_FOUND','REFUSED_PAY','OTHER')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, driver_id)
);

CREATE TABLE IF NOT EXISTS tinulung_blocklist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES tinulung_users(id) ON DELETE SET NULL,
  report_id uuid REFERENCES tinulung_fake_order_reports(id) ON DELETE SET NULL,
  device_id text,
  fingerprint text,
  ip_address text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  unblocked_at timestamptz,
  unblocked_by text,
  unblock_reason text
);
CREATE INDEX IF NOT EXISTS idx_blocklist_device ON tinulung_blocklist(device_id) WHERE active AND device_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_blocklist_fingerprint ON tinulung_blocklist(fingerprint) WHERE active AND fingerprint IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_blocklist_ip ON tinulung_blocklist(ip_address) WHERE active AND ip_address IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_blocklist_user ON tinulung_blocklist(user_id) WHERE active;
