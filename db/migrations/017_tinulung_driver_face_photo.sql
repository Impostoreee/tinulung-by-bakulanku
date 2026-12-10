-- ============================================================================
-- 017 — Foto wajah driver jadi dokumen wajib (FOTO_WAJAH)
-- ============================================================================
-- Perintah Andrea 11 Des 2026: driver nantinya wajib punya foto KTP,
-- foto wajah, foto STNK, dan foto kendaraan. Foto wajah (selfie) adalah
-- dokumen baru FOTO_WAJAH — dipakai sebagai foto profil driver di
-- halaman order live admin (DriverBadge) dan jadi syarat dispatch.
--
-- SIM TETAP wajib: daftar Andrea tidak menyebut SIM, tapi SIM adalah
-- syarat legal mengemudi — menghapusnya akan membolehkan driver tanpa
-- SIM menerima order. Bila Andrea memang ingin SIM dihapus, itu
-- perubahan terpisah yang harus ia putuskan secara eksplisit.
--
-- Dokumen wajib menjadi 5: KTP, SIM, STNK, FOTO_KENDARAAN, FOTO_WAJAH.
-- SKCK tetap opsional.
--
-- Perubahan:
--   1. CHECK doc_type di tinulung_driver_documents ditambah 'FOTO_WAJAH'.
--   2. tinulung_refresh_driver_status: 5 jenis wajib, APPROVED bila
--      kelimanya APPROVED (sebelumnya 4).
--   3. Sinkronisasi ulang status driver yang sudah ada (idempotent,
--      pola yang sama seperti migrasi 004; saat ini 0 driver).
-- Aman diulang (idempotent): DROP CONSTRAINT IF EXISTS + CREATE OR
-- REPLACE FUNCTION + DO sinkronisasi.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CHECK doc_type: tambah 'FOTO_WAJAH'
-- ----------------------------------------------------------------------------
ALTER TABLE tinulung_driver_documents
    DROP CONSTRAINT IF EXISTS tinulung_driver_documents_doc_type_check;
ALTER TABLE tinulung_driver_documents
    ADD CONSTRAINT tinulung_driver_documents_doc_type_check
    CHECK (doc_type IN ('KTP', 'SIM', 'STNK', 'FOTO_KENDARAAN', 'FOTO_WAJAH', 'SKCK'));

COMMENT ON TABLE tinulung_driver_documents IS
    'Dokumen KYC driver (KTP/SIM/STNK/foto kendaraan/foto wajah wajib; SKCK opsional, tidak wajib). Foto wajah dipakai sebagai foto profil driver di admin.';

-- ----------------------------------------------------------------------------
-- 2. Fungsi turunan status driver dari dokumen (5 dokumen wajib)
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
           AND doc_type IN ('KTP', 'SIM', 'STNK', 'FOTO_KENDARAAN', 'FOTO_WAJAH')
         ORDER BY doc_type, created_at DESC
      ) latest;

    IF v_approved = 5 THEN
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
           -- 5 dokumen APPROVED).
           is_online = CASE WHEN v_new = 'APPROVED' THEN is_online ELSE false END,
           updated_at = now()
     WHERE id = p_driver_id;
    RETURN v_new;
END;
$$;
COMMENT ON FUNCTION tinulung_refresh_driver_status(uuid) IS
    'Turunkan status driver dari dokumen wajib terbarunya (KTP/SIM/STNK/FOTO_KENDARAAN/FOTO_WAJAH; SKCK opsional diabaikan). SUSPENDED tidak disentuh. Dipanggil aplikasi setelah review/upload dokumen.';

-- ----------------------------------------------------------------------------
-- 3. Sinkronisasi ulang status driver yang sudah ada (sekali jalan)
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
-- Akhir migrasi 017
-- ============================================================================
