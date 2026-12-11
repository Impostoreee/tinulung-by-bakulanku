-- ============================================================================
-- 020 — Lampiran chat driver–penumpang (foto/dokumen)
-- ============================================================================
-- Perintah Andrea 11 Des 2026: chat order di home driver (menu Pesan)
-- bisa kirim foto/dokumen, bukan hanya teks.
--   * Kolom lampiran di tinulung_chat_messages: attachment_type
--     ('image' | 'file'), attachment_name, attachment_mime,
--     attachment_size_bytes.
--   * Isi file sebagai bytea di tinulung_chat_attachment_files
--     (pola yang sama seperti dokumen driver — migrasi 004 — dan foto
--     bukti order — migrasi 018): dibaca HANYA lewat route /file yang
--     memeriksa sesi (pelanggan pemilik / driver yang ditugaskan /
--     admin). Tidak ada URL publik.
--   * Jenis file: gambar JPG/PNG/WebP + dokumen PDF, maks 5 MB
--     (validator yang sama seperti dokumen driver; DOC/DOCX tidak
--     didukung validator itu, jadi tidak diterima).
--   * Pesan boleh hanya lampiran (message kosong) — kolom `message`
--     tetap text (nullable sejak migrasi 003), diisi '' bila kosong.
-- Aman diulang (idempotent): ADD COLUMN IF NOT EXISTS +
-- CREATE TABLE IF NOT EXISTS.
-- Diterapkan ke database live di VPS sebelum push/deploy (seperti 018),
-- supaya kode baru tidak berjalan sebelum kolom/tabel tersedia.
-- ============================================================================

ALTER TABLE tinulung_chat_messages
    ADD COLUMN IF NOT EXISTS attachment_type text
        CHECK (attachment_type IS NULL OR attachment_type IN ('image', 'file')),
    ADD COLUMN IF NOT EXISTS attachment_name text,
    ADD COLUMN IF NOT EXISTS attachment_mime text,
    ADD COLUMN IF NOT EXISTS attachment_size_bytes int
        CHECK (attachment_size_bytes IS NULL OR attachment_size_bytes >= 0);
COMMENT ON COLUMN tinulung_chat_messages.attachment_type IS
    'Jenis lampiran pesan chat: image = gambar (tampil sebagai thumbnail), file = dokumen (tautan unduh). NULL = pesan teks saja.';
COMMENT ON COLUMN tinulung_chat_messages.attachment_name IS
    'Nama asli file lampiran (ditampilkan di bubble chat / tautan unduh).';
COMMENT ON COLUMN tinulung_chat_messages.attachment_mime IS
    'Tipe MIME file lampiran (image/jpeg, image/png, image/webp, application/pdf).';
COMMENT ON COLUMN tinulung_chat_messages.attachment_size_bytes IS
    'Ukuran file lampiran dalam byte (maks 5 MB, ditegakkan validator).';

CREATE TABLE IF NOT EXISTS tinulung_chat_attachment_files (
    message_id      uuid PRIMARY KEY REFERENCES tinulung_chat_messages (id) ON DELETE CASCADE,
    file_name       text NOT NULL,
    mime_type       text NOT NULL,
    file_size_bytes int NOT NULL CHECK (file_size_bytes >= 0),
    data            bytea NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE tinulung_chat_attachment_files IS
    'Isi file lampiran chat (bytea). HANYA dibaca lewat route /file (sesi pelanggan pemilik / driver yang ditugaskan / admin); tidak ada URL publik.';

-- ============================================================================
-- Akhir migrasi 020
-- ============================================================================
