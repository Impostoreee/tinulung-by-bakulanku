# Checklist Uji End-to-End Tinulung

**Status dokumen: rencana uji — JANGAN dijalankan sekarang.**
Alasan: migrasi 002/003/004/005 belum dijalankan ke VPS dan kode terbaru belum di-deploy. Uji live hanya bermakna setelah prasyarat di bawah beres dan disetujui pemilik.

**Aturan keras selama uji:**
- Tarif tetap rumus Nujek ×80%, bagi hasil 95% driver / 5% Bakulanku, surge 1.00, peta Google Maps.
- Jangan tampilkan ke pelanggan: harga /km, pendapatan driver, atau pembagian 95/5.
- **Semua akun/order/driver uji HARUS dihapus setelah uji selesai** (lihat bagian 7). Tidak ada data demo/palsu yang boleh tertinggal di produksi.
- Jangan pakai nomor HP / KTP / SIM / STNK asli untuk akun uji — pakai data uji yang jelas-jelas fiktif dan mudah dikenali (mis. nama diawali `UJI-`).
- Jangan uji dengan uang asli: top-up gateway masih menunggu aktivasi (Duitku Production D26145 Inactive, DANA masih Production Testing). Uji bayar memakai **Saldo** yang dikredit manual dari ledger / akun uji, bukan lewat gateway.

---

## 0. Prasyarat (semua harus ✅ sebelum langkah 1)

| # | Prasyarat | Cara cek |
|---|-----------|----------|
| 0.1 | Migrasi 002 (auth/sesi/OTP), 003 (realtime outbox), 004 (earnings/dokumen/storage), 005 (gateway top-up) sudah dijalankan ke Postgres 18 VPS | `psql`: tabel `tinulung_users`, `tinulung_sessions`, `tinulung_realtime_outbox`, `tinulung_driver_document_files`, `tinulung_gateway_topups` ada |
| 0.2 | Kode terbaru sudah di-deploy ke Vercel (project `tinulung`) dan status deployment **Ready** | Vercel → Deployments → Ready; buka `https://tinulung.bakulanku.web.id` |
| 0.3 | `DATABASE_URL` di Vercel menunjuk Postgres VPS | `GET /api/tinulung/tariffs` menjawab tarif (bukan 503) |
| 0.4 | `TINULUNG_ADMIN_PIN` sudah diset + redeploy (lihat `~/workspace/your_files/tinulung-admin-pin-instruksi.md`) | `POST /api/tinulung/auth/admin` dengan PIN benar → sesi ADMIN; tanpa PIN → 503 `ADMIN_NOT_CONFIGURED` |
| 0.5 | OTP WhatsApp siap (kredensial MessageCentral di settings/env; template `bakulan_otp` aktif) | Kirim OTP uji ke nomor HP uji; kode diterima ≤ 60 detik |
| 0.6 | Pusher (bila mau uji WebSocket): env `TINULUNG_REALTIME_PROVIDER=pusher` + `PUSHER_APP_ID/KEY/SECRET/CLUSTER` | Bila belum ada, uji tetap jalan lewat polling `/events` (UI menulis "Diperbarui berkala") — catat sebagai batas, bukan gagal |
| 0.7 | Saldo uji: akun pelanggan uji punya saldo cukup (lihat langkah 5) | `GET /api/tinulung/wallet` |

**Bila 0.1–0.4 belum beres: BERHENTI, jangan lanjut.**

---

## 1. Daftar pelanggan

| Langkah | Cara | Lolos ✅ | Gagal ❌ |
|---------|------|----------|----------|
| 1.1 | Buka `/daftar`, isi nama + nomor HP uji + kata sandi | Akun dibuat; tidak ada error 500 | Error 500 / akun tidak tercatat di `tinulung_users` |
| 1.2 | Daftar lagi dengan nomor HP yang sama | Ditolak dengan pesan jelas (duplikat) | Akun ganda tercipta |
| 1.3 | Daftar dengan nomor HP tidak valid (mis. terlalu pendek) | Ditolak 400 dengan pesan jelas | Lolos / error 500 |

## 2. Login OTP

| Langkah | Cara | Lolos ✅ | Gagal ❌ |
|---------|------|----------|----------|
| 2.1 | `/masuk` → minta OTP ke nomor HP uji | OTP terkirim via WhatsApp ≤ 60 detik | Tidak terkirim / 502 `OTP_SEND_FAILED` (cek kredensial MessageCentral + status template di Meta) |
| 2.2 | Masukkan OTP benar | Sesi dibuat (cookie httpOnly), header menampilkan nama + saldo | 401 padahal OTP benar |
| 2.3 | Masukkan OTP salah 3x | Ditolak; akun/nomor tidak terkunci permanen | OTP salah diterima / akun terkunci tanpa jalan pulih |
| 2.4 | Masukkan OTP kedaluwarsa (tunggu sampai lewat masa berlaku) | Ditolak, diminta minta OTP baru | OTP lama masih bisa dipakai |
| 2.5 | Refresh halaman setelah login | Tetap masuk (sesi bertahan); tombol Masuk/Daftar hilang | Terlempar ke halaman masuk |

## 3. Buat order (pelanggan)

| Langkah | Cara | Lolos ✅ | Gagal ❌ |
|---------|------|----------|----------|
| 3.1 | `/pesan-cepat` atau `/dashboard/pesan`: isi jemput + tujuan (pilih dari saran Google Places) | Peta OSM tampil, rute tergambar, jarak + durasi Google Maps muncul | Peta kosong / jarak tidak terhitung |
| 3.2 | Pilih layanan T-Bike, lalu ganti ke T-Car Hemat dan T-Delivere Motor | Tarif berubah sesuai layanan; **tarif = Nujek ×80%** (cek: T-Bike 5 km = Rp19.360; T-Car Hemat 5 km = Rp42.240) | Tarif tidak sama dengan rumus / harga /km tampil ke pelanggan |
| 3.3 | Pilih pembayaran **Saldo** → Pesan sekarang | Order dibuat, status `SEARCHING`, muncul di Riwayat; state log tercatat | Order tidak dibuat / status bukan SEARCHING |
| 3.4 | Buat order tanpa tujuan | Ditolak dengan pesan jelas | Order kosong tercipta |
| 3.5 | Cek `GET /api/tinulung/orders/[id]` sebagai pelanggan | Detail tampil; **HP termasker, tanpa info pendapatan driver / bagi hasil** | Ada harga /km, pendapatan driver, atau bagi 95/5 yang bocor ke respons pelanggan |

## 4. Dispatch + driver uji

**Siapkan dulu (sebelum 4.1):** akun driver uji `UJI-Driver-1` — daftar sebagai driver, unggah 4 dokumen wajib (KTP/SIM/STNK/foto kendaraan, file uji), admin APPROVE keempatnya lewat review per-dokumen → status driver APPROVED; driver set **online** + GPS **fresh** (< 15 detik, lokasi dekat titik jemput, radius 1,5 km).

| Langkah | Cara | Lolos ✅ | Gagal ❌ |
|---------|------|----------|----------|
| 4.1 | Setelah order SEARCHING, jalankan dispatch (`POST /api/tinulung/dispatch` atau otomatis dari pembuatan order) | Driver uji menerima tawaran (offer) dalam 30 detik | Tidak ada tawaran / driver tidak eligible padahal syarat terpenuhi |
| 4.2 | Driver uji ACCEPT | Order → `ASSIGNED`; pelanggan melihat nama + kendaraan driver | Status tidak berubah / double-accept tidak ditolak 409 |
| 4.3 | Driver kedua (bila ada) ACCEPT order yang sama | Ditolak 409 (sudah diambil) | Dua driver ter-assign ke satu order |
| 4.4 | Driver REJECT (uji dengan order kedua) | Tawaran lanjut ke kandidat berikut / tetap SEARCHING bila kandidat habis | Order menggantung tanpa status jelas |
| 4.5 | Driver tekan "Sudah tiba" → "Mulai perjalanan" → "Selesai" | Status berurutan `ARRIVED` → `IN_TRIP` → `COMPLETED`; tiap transisi tercatat di state log | Lompat status (mis. SEARCHING → COMPLETED) lolos |
| 4.6 | Selama IN_TRIP: cek live tracking di HP pelanggan | Posisi driver bergerak di peta OSM + kesegaran GPS tampil | Posisi tidak update / peta kosong |
| 4.7 | Cek chat order (pelanggan ↔ driver) | Pesan terkirim + diterima (WS bila Pusher ada, polling bila tidak) | Pesan hilang / hanya satu arah |
| 4.8 | Cek tombol SOS (tanpa menekan darurat sungguhan — cukup buka dan batalkan) | Nomor darurat 112/110/118/119 tampil; SOS tercatat bila ditekan | SOS tidak tercatat / nomor salah |

## 5. Bayar Saldo

**Siapkan dulu:** saldo akun pelanggan uji ≥ total fare (kredit manual via ledger oleh operator — catat jumlahnya; BUKAN lewat gateway).

| Langkah | Cara | Lolos ✅ | Gagal ❌ |
|---------|------|----------|----------|
| 5.1 | Setelah order COMPLETED, bayar dari Saldo (`POST /api/tinulung/wallet/pay`) | Saldo pelanggan berkurang tepat `total_fare`; status bayar PAID | Saldo berkurang dua kali / jumlah salah |
| 5.2 | Tekan bayar lagi (replay) | Dijawab PAID + `duplicate: true`, saldo TIDAK berkurang lagi | Saldo terpotong kedua kali |
| 5.3 | Cek ledger (admin / `GET /wallet/transactions`) | Ada 3 entri seimbang: debit dompet pelanggan `total_fare`, kredit `DRIVER_PAYABLE` 95%, kredit `PLATFORM` 5% (tanpa selisih Rp1) | Jumlah tidak seimbang / bagi hasil tampil di respons pelanggan |
| 5.4 | Cek pendapatan driver (`/driver` → earnings) | Pendapatan driver uji = 95% total fare | Pendapatan 0 / salah hitung |
| 5.5 | Batalkan order lain yang masih SEARCHING dan sudah dibayar Saldo (bila ada) | Refund penuh ke dompet (`refund:<order_id>`), idempoten | Tidak ada refund / refund ganda |

## 6. Rating

| Langkah | Cara | Lolos ✅ | Gagal ❌ |
|---------|------|----------|----------|
| 6.1 | Pelanggan beri rating + ulasan untuk driver (order COMPLETED + PAID) | Rating tersimpan; rata-rata driver berubah | Rating bisa dikirim untuk order yang belum selesai |
| 6.2 | Driver beri rating balik ke pelanggan | Tersimpan | Gagal / tertukar arah |
| 6.3 | Kirim rating kedua untuk order yang sama | Ditolak (satu rating per order per arah) | Rating ganda menumpuk |
| 6.4 | Cek tampilan rating | Pelanggan TIDAK melihat pendapatan / bagi hasil driver lewat rating | Ada info pendapatan yang bocor |

## 7. Bersih-bersih SETELAH uji (WAJIB — jangan dilewati)

| # | Aksi | Cara |
|---|------|------|
| 7.1 | Hapus order uji | Hapus baris `tinulung_orders` + `tinulung_order_state_logs` + `tinulung_order_chats` + `tinulung_ratings` + `tinulung_dispatch_attempts` untuk order uji (catat ID-nya selama uji) |
| 7.2 | Hapus akun driver uji + dokumennya | Hapus `tinulung_drivers` + `tinulung_driver_documents` + `tinulung_driver_document_files` + `tinulung_users` (driver uji) |
| 7.3 | Hapus akun pelanggan uji | Hapus `tinulung_users` + `tinulung_sessions` pelanggan uji |
| 7.4 | Nol-kan ledger uji | Hapus entri `tinulung_ledger_entries` terkait akun uji (top-up manual, pay, refund, 95/5) — saldo akun uji harus kembali 0 dan tidak memengaruhi total saldo dompet produksi |
| 7.5 | Hapus top-up gateway uji (bila ada) | Hapus `tinulung_gateway_topups` berkode `TP-...` milik akun uji |
| 7.6 | Verifikasi bersih | `SELECT count(*)`: tidak ada baris dengan nama/kode `UJI-` di users/drivers/orders/ledger; total saldo dompet produksi sama seperti sebelum uji; `GET /api/tinulung/admin/overview` tidak menampilkan order/driver uji |

**Verifikasi akhir oleh pemilik:** admin overview menunjukkan 0 order uji, 0 driver uji, dan tidak ada pelanggan `UJI-`. Bila ada yang tertinggal, ulangi 7.1–7.6 sebelum menyatakan produksi siap.

---

## 8. Yang TIDAK diuji di sini (menunggu aktivasi / keputusan terpisah)

- **Top-up via Duitku/DANA (uang asli):** menunggu aktivasi Duitku Production D26145 + Go Live DANA + kredensial env. Kode callback sudah siap (migrasi 005, `duitku-callback`, `dana-notify`); uji gateway memakai Sandbox + nomor referensi `TP-...` terpisah setelah aktivasi, BUKAN di uji ini.
- **Login Google di dashboard:** consent screen masih "Testing" — hanya test user terdaftar yang bisa login.
- **Top-up dari halaman Dompet:** halaman Dompet masih simulasi lokal — tombol top-up belum disambungkan ke `POST /wallet` + `payment_url`. Sambungkan setelah gateway aktif (lihat catatan TODO di `app/lib/tinulung-api-notes.md`).
- **Driver sungguhan:** belum ada; seluruh uji memakai driver uji yang dihapus setelahnya.
