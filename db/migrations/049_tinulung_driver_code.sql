-- 049: kode ID driver TL-xxxx (perintah Andrea 12 Des 2026).
-- Penomoran urut dari sequence: driver existing diisi menurut
-- created_at (driver pertama TL-0001), driver baru otomatis dari
-- DEFAULT kolom. Unik + stabil; UUID tetap kunci internal.
-- Idempoten: aman dijalankan ulang.

CREATE SEQUENCE IF NOT EXISTS tinulung_driver_code_seq;

ALTER TABLE tinulung_drivers
  ADD COLUMN IF NOT EXISTS driver_code text;

-- Isi driver existing yang belum berkode, urut pendaftaran.
WITH numbered AS (
  SELECT id,
         ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS rn
    FROM tinulung_drivers
   WHERE driver_code IS NULL
),
base AS (
  SELECT COALESCE(MAX(NULLIF(regexp_replace(driver_code, '\D', '', 'g'), '')::bigint), 0) AS maxn
    FROM tinulung_drivers
   WHERE driver_code IS NOT NULL
)
UPDATE tinulung_drivers d
   SET driver_code = 'TL-' || lpad((base.maxn + numbered.rn)::text, 4, '0')
  FROM numbered, base
 WHERE d.id = numbered.id;

-- Sequence lanjut sesudah nomor terbesar yang sudah terpakai.
SELECT setval(
  'tinulung_driver_code_seq',
  GREATEST(
    COALESCE((SELECT MAX(NULLIF(regexp_replace(driver_code, '\D', '', 'g'), '')::bigint)
                FROM tinulung_drivers), 0),
    1
  ),
  EXISTS (SELECT 1 FROM tinulung_drivers WHERE driver_code IS NOT NULL)
);

ALTER TABLE tinulung_drivers
  ALTER COLUMN driver_code
  SET DEFAULT ('TL-' || lpad(nextval('tinulung_driver_code_seq')::text, 4, '0'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_tinulung_drivers_driver_code_unique
  ON tinulung_drivers (driver_code);

ALTER TABLE tinulung_drivers
  ALTER COLUMN driver_code SET NOT NULL;
