-- 042 — Idempotency pembuatan order (Paket B batch kritis #4,
-- 11 Des 2026). Wizard membuat UUID per niat order dan mengirimnya
-- sebagai idempotency_key di POST /api/tinulung/orders; kunci yang
-- sama (klik dua kali, dispatch gagal lalu tekan lagi, respons
-- hilang di jaringan) mengembalikan order yang SAMA, bukan order
-- kedua — Saldo tidak terpotong dua kali untuk satu niat.
--
-- Anti-IDOR: keunikan per (customer_id, idempotency_key), bukan
-- global. Kunci pelanggan lain tidak pernah mengembalikan order
-- orang lain; tebakan UUID orang lain hanya membuat order sendiri.
--
-- Indeks unik PARSIAL mengecualikan order CANCELLED: order yang
-- sudah dibatalkan tidak lagi menahan kuncinya, jadi niat yang sama
-- sesudah batal boleh menjadi order baru (klien juga mengganti
-- kunci bila rute/layanan/isi berubah berarti). Selama order aktif
-- (termasuk COMPLETED), satu kunci = satu order per pelanggan.
-- Balapan dua POST bersamaan dengan kunci sama: yang kalah kena
-- 23505 pada indeks ini, transaksinya rollback (potongan Saldo
-- ikut batal), lalu server membaca + mengembalikan order pemenang.
--
-- Kolom nullable: order lama dan klien tanpa kunci tetap jalan
-- seperti sebelumnya (tanpa jaminan idempotency).
-- Idempoten: aman dijalankan ulang (IF NOT EXISTS).
-- WAJIB diterapkan SEBELUM deploy kode Paket B (POST orders membaca
-- + menulis kolom ini bila klien mengirim kunci; wizard baru selalu
-- mengirim). JANGAN jalankan migrasi ini ke VPS tanpa persetujuan
-- pemilik.

ALTER TABLE tinulung_orders
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS tinulung_orders_customer_idempotency_key_uidx
  ON tinulung_orders (customer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND status <> 'CANCELLED';
