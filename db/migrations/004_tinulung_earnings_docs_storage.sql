-- ============================================================================
-- Tinulung by Bakulanku — 004: Pendapatan driver, review dokumen
-- per-dokumen, dan storage file dokumen driver
-- ----------------------------------------------------------------------------
-- Menindaklanjuti deploy Kawai0511 (butir yang masih jadi catatan):
--   1. Pendapatan driver dibaca dari ledger DRIVER_PAYABLE (bukan kolom
--      saldo) — TIDAK butuh tabel baru; endpoint memakai
--      tinulung_ledger_entries yang sudah ada. Indeks (account,
--      created_at DESC) ditambahkan di sini supaya query pendapatan +
--      riwayat mutasi dompet tidak full-scan.
--   2. Review dokumen per-dokumen: kolom rejection_reason (alasan
--      penolakan wajib diisi saat REJECTED) + fungsi
--      tinulung_refresh_driver_status() yang menurunkan status driver
--      keseluruhan dari status dokumen terbarunya:
--        * SUSPENDED tidak pernah diubah fungsi ini (tindakan manual
--          admin; hanya dibuka lewat aksi admin eksplisit).
--        * Semua 4 dokumen wajib (KTP/SIM/STNK/FOTO_KENDARAAN)
--          APPROVED -> APPROVED.
--        * Ada dokumen wajib REJECTED (terbaru) -> REJECTED.
--        * Selain itu (belum diunggah / PENDING / EXPIRED) -> PENDING.
--        * SKCK opsional — tidak memengaruhi status.
--      Bila status baru bukan APPROVED, driver dipaksa offline
--      (is_online = false) supaya tidak menerima dispatch.
--   3. Storage file dokumen: tabel tinulung_driver_document_files
--      (bytea di Postgres yang sama). Backend aktif = 'db' — jalan di
--      Vercel + VPS tanpa layanan/kredensial eksternal; kolom
--      storage_backend + storage_key disiapkan untuk backend lain
--      (mis. object storage) lewat interface
--      app/lib/tinulung-doc-storage.js. File TIDAK PERNAH publik:
--      hanya bisa dibaca lewat route /file yang memeriksa sesi
--      (driver pemilik atau admin).
--   4. PERBAIKAN BUG (ditemukan saat membangun endpoint ini, dicek ke
--      VPS 10 Des 2026): kolom tinulung_ledger_entries.entry_type
--      NOT NULL tanpa default, tapi insertLedger() di
--      app/lib/tinulung-helpers.js TIDAK PERNAH mengisinya — semua
--      INSERT ledger gagal (tabel live masih 0 baris). Mulai migrasi
--      ini entry_type diberi DEFAULT 'PAYMENT' supaya INSERT lama
--      tidak gagal, dan insertLedger() diperbaiki mengisi entry_type
--      secara eksplisit (default = ref_type pemanggil).
-- Idempotent: aman dijalankan ulang (IF NOT EXISTS / ADD COLUMN IF NOT
-- EXISTS / CREATE OR REPLACE).
-- Target: Postgres 18, database `bakulan` (VPS 151.244.239.236).
-- JANGAN jalankan migrasi ini ke VPS tanpa persetujuan pemilik.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Perbaikan bug entry_type ledger (lihat header)
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_ledger_entries
    ALTER COLUMN entry_type SET DEFAULT 'PAYMENT';

-- Indeks untuk query pendapatan driver + riwayat mutasi dompet
-- (filter account + urut created_at DESC + paginasi).
CREATE INDEX IF NOT EXISTS idx_tinulung_ledger_entries_account_created
    ON tinulung_ledger_entries (account, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tinulung_ledger_entries_account_ref
    ON tinulung_ledger_entries (account, ref_type, created_at DESC);

-- ----------------------------------------------------------------------------
-- 1. Kolom baru tinulung_driver_documents
-- ----------------------------------------------------------------------------
-- rejection_reason: alasan penolakan, WAJIB diisi aplikasi saat status
--   REJECTED (ditegakkan di route, bukan CHECK — supaya baris lama
--   tetap valid).
-- file_name / mime_type / file_size_bytes: metadata file yang diunggah
--   (dipakai halaman driver + admin; tanpa ini admin tidak tahu apa
--   yang diunggah).
-- storage_backend: 'db' (bytea di tabel di bawah, aktif) atau nama
--   backend lain di masa depan ('s3', 'vps', ...); 'external' = hanya
--   tautan file_url lama (era sebelum storage file ada).
-- storage_key: kunci objek di backend eksternal (NULL untuk backend db).
ALTER TABLE tinulung_driver_documents
    ADD COLUMN IF NOT EXISTS rejection_reason text,
    ADD COLUMN IF NOT EXISTS file_name text,
    ADD COLUMN IF NOT EXISTS mime_type text,
    ADD COLUMN IF NOT EXISTS file_size_bytes int CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
    ADD COLUMN IF NOT EXISTS storage_backend text NOT NULL DEFAULT 'external',
    ADD COLUMN IF NOT EXISTS storage_key text;

COMMENT ON COLUMN tinulung_driver_documents.rejection_reason IS
    'Alasan penolakan dokumen (wajib diisi admin saat status REJECTED; dibaca driver pemilik).';
COMMENT ON COLUMN tinulung_driver_documents.storage_backend IS
    'Backend penyimpanan file: db = bytea di tinulung_driver_document_files (aktif); external = hanya tautan file_url lama.';

-- Baris dokumen lama yang punya file_url tapi belum punya backend yang
-- jelas ditandai 'external' (sudah default di atas). Baris tanpa file
-- pun tetap 'external' sampai file sungguhan diunggah.

-- ----------------------------------------------------------------------------
-- 2. tinulung_driver_document_files — isi file dokumen (bytea)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tinulung_driver_document_files (
    document_id     uuid PRIMARY KEY REFERENCES tinulung_driver_documents (id) ON DELETE CASCADE,
    file_name       text NOT NULL,
    mime_type       text NOT NULL,
    file_size_bytes int NOT NULL CHECK (file_size_bytes >= 0),
    data            bytea NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_driver_document_files IS
    'Isi file dokumen KYC driver (satu file per baris dokumen). Disimpan di Postgres yang sama — jalan di Vercel + VPS tanpa layanan eksternal. HANYA dibaca lewat route /file (sesi driver pemilik / admin); tidak ada URL publik.';

-- ----------------------------------------------------------------------------
-- 3. Fungsi turunan status driver dari dokumen
-- ----------------------------------------------------------------------------
-- Aturan (lihat header). Mengembalikan status baru dan MENULISNYA ke
-- tinulung_drivers (kecuali SUSPENDED yang tidak disentuh). Dipanggil
-- aplikasi dari route review dokumen + route upload dokumen, di dalam
-- transaksi yang sama dengan perubahan dokumennya.
CREATE OR REPLACE FUNCTION tinulung_refresh_driver_status(p_driver_id uuid)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_current text;
    v_new text;
    v_approved int;
    v_rejected int;
BEGIN
    SELECT status INTO v_current
      FROM tinulung_drivers WHERE id = p_driver_id;
    IF v_current IS NULL THEN
        RETURN NULL;
    END IF;
    -- SUSPENDED adalah tindakan manual admin — turunan dokumen tidak
    -- boleh membukanya diam-diam.
    IF v_current = 'SUSPENDED' THEN
        RETURN v_current;
    END IF;

    -- Status TERBARU per jenis dokumen wajib (baris terbaru per doc_type).
    SELECT
        COUNT(*) FILTER (WHERE status = 'APPROVED'),
        COUNT(*) FILTER (WHERE status = 'REJECTED')
      INTO v_approved, v_rejected
      FROM (
        SELECT DISTINCT ON (doc_type) doc_type, status
          FROM tinulung_driver_documents
         WHERE driver_id = p_driver_id
           AND doc_type IN ('KTP', 'SIM', 'STNK', 'FOTO_KENDARAAN')
         ORDER BY doc_type, created_at DESC
      ) latest;

    IF v_approved = 4 THEN
        v_new := 'APPROVED';
    ELSIF v_rejected > 0 THEN
        v_new := 'REJECTED';
    ELSE
        v_new := 'PENDING';
    END IF;

    UPDATE tinulung_drivers
       SET status = v_new,
           -- Driver yang belum APPROVED tidak boleh online / menerima
           -- dispatch (konsisten dengan aturan dispatch: APPROVED +
           -- 4 dokumen APPROVED).
           is_online = CASE WHEN v_new = 'APPROVED' THEN is_online ELSE false END,
           updated_at = now()
     WHERE id = p_driver_id;
    RETURN v_new;
END;
$$;
COMMENT ON FUNCTION tinulung_refresh_driver_status(uuid) IS
    'Turunkan status driver dari dokumen wajib terbarunya (KTP/SIM/STNK/FOTO_KENDARAAN; SKCK opsional diabaikan). SUSPENDED tidak disentuh. Dipanggil aplikasi setelah review/upload dokumen.';

-- ----------------------------------------------------------------------------
-- 4. Sinkronisasi ulang status driver yang sudah ada (sekali jalan)
-- ----------------------------------------------------------------------------
-- Driver yang statusnya masih PENDING/APPROVED/REJECTED dihitung ulang
-- dari dokumennya; SUSPENDED dibiarkan. Aman diulang (idempotent).
DO $$
DECLARE
    r record;
BEGIN
    FOR r IN SELECT id FROM tinulung_drivers WHERE status IN ('PENDING', 'APPROVED', 'REJECTED') LOOP
        PERFORM tinulung_refresh_driver_status(r.id);
    END LOOP;
END $$;

-- ============================================================================
-- Akhir migrasi 004
-- ============================================================================
