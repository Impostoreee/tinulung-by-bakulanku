-- 052 — Klaster keamanan/dokumen audit T Driver (2, 11, 12).
--
-- 2. Bukti OTP pendaftaran sekali pakai: saat OTP REGISTRATION
--    terverifikasi, server menerbitkan token acak dan hanya menyimpan
--    HASH-nya di baris kode itu (proof_token_hash). Formulir daftar
--    driver wajib mengirim token itu; konsumsi atomik (proof_consumed_at)
--    terjadi dalam transaksi yang sama dengan pembuatan baris driver.
--    Tanpa token / token nomor lain / kedaluwarsa / sudah dipakai =
--    ditolak. Sebelumnya bukti hanya "nomor ini pernah terverifikasi
--    10 menit terakhir", sehingga orang lain yang tahu nomor itu baru
--    saja terverifikasi bisa ikut mendaftar memakai bukti tersebut.
--
-- 11. Masa berlaku SIM/STNK: unggahan baru wajib expires_at (ditegakkan
--    di aplikasi). Dokumen LAMA yang expires_at-nya NULL tidak langsung
--    mematikan driver yang sudah APPROVED (mis. akun uji TL-0001):
--    diberi masa tenggang 30 hari sejak migrasi ini dijalankan
--    (expiry_grace_until) untuk melengkapi tanggal lewat unggah ulang /
--    review admin; sesudah tenggang lewat, dispatch + accept berhenti
--    sampai tanggal dilengkapi. Pengingat tampil di Dokumen/Akun.
--
-- 12. Jalur dokumen JSON {doc_type, file_url} dimatikan untuk driver di
--    aplikasi (hanya multipart file langsung). Baris lama storage_backend
--    'external' TIDAK dihapus — admin tetap bisa melihat file lama.
--
-- Jalankan migrasi ini SEBELUM deploy kode klaster ini (pola repo).

ALTER TABLE tinulung_otp_codes
  ADD COLUMN IF NOT EXISTS proof_token_hash text,
  ADD COLUMN IF NOT EXISTS proof_consumed_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS tinulung_otp_codes_proof_token_hash_idx
  ON tinulung_otp_codes (proof_token_hash)
  WHERE proof_token_hash IS NOT NULL;

COMMENT ON COLUMN tinulung_otp_codes.proof_token_hash IS
  'Hash SHA-256 token bukti pendaftaran sekali pakai (purpose REGISTRATION); token mentah hanya dikembalikan sekali ke klien saat OTP terverifikasi.';
COMMENT ON COLUMN tinulung_otp_codes.proof_consumed_at IS
  'Kapan token bukti pendaftaran dikonsumsi (atomik bersama pembuatan driver); terisi = tidak bisa dipakai lagi.';

ALTER TABLE tinulung_driver_documents
  ADD COLUMN IF NOT EXISTS expiry_grace_until date;

COMMENT ON COLUMN tinulung_driver_documents.expiry_grace_until IS
  'Masa tenggang dokumen SIM/STNK lama tanpa expires_at (migrasi 052): dispatch/accept masih boleh sampai tanggal ini; sesudahnya wajib lengkapi masa berlaku.';

-- Masa tenggang 30 hari untuk SIM/STNK lama yang belum punya tanggal.
-- Hanya baris yang belum pernah diberi tenggang (idempoten bila migrasi
-- dijalankan ulang: tenggang tidak diperpanjang diam-diam).
UPDATE tinulung_driver_documents
   SET expiry_grace_until = CURRENT_DATE + 30
 WHERE doc_type IN ('SIM', 'STNK')
   AND expires_at IS NULL
   AND expiry_grace_until IS NULL;
