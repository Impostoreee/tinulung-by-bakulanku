# API Backend Tinulung — Catatan

Fase 2. Route handlers Next.js App Router di `app/api/tinulung/...`, lib di
`app/lib/tinulung-*.js`. **Jangan commit/push/deploy dari tugas ini.**
Semua respons JSON: `{ ok: true, data }` atau `{ ok: false, error, code }`.

## Dependensi & env

- `pg` ditambahkan ke `package.json` (belum `npm install` — jalankan
  `npm install` sebelum build/deploy; Vercel menginstal otomatis dari
  `package.json`).
- `DATABASE_URL` — Postgres (VPS Bakulanku). Tanpa ini semua endpoint DB
  menjawab `503 DB_NOT_CONFIGURED`; tarif publik fallback ke konstanta rumus.
- `TINULUNG_ADMIN_PIN` — PIN admin. Dipakai sekali di POST /auth/admin
  untuk membuat sesi ADMIN (cookie httpOnly). Bila belum diset, endpoint
  admin menjawab `503 ADMIN_NOT_CONFIGURED` (bukan 401). Jangan hardcode
  kredensial. Cara menyetel: lihat
  `~/workspace/your_files/tinulung-admin-pin-instruksi.md`.
- `DUITKU_MERCHANT_CODE` / `DUITKU_API_KEY` / `DUITKU_MODE`
  (`sandbox` default; `production` hanya bila merchant D26145 sudah
  aktif) — kredensial Duitku untuk top-up. Tanpa keduanya, POST /wallet
  dengan `gateway: 'duitku'` menjawab 503 GATEWAY_NOT_CONFIGURED.
- `DANA_MERCHANT_ID` / `DANA_CLIENT_ID` / `DANA_PRIVATE_KEY` /
  `DANA_PUBLIC_KEY` / `DANA_MODE` (`sandbox` default) /
  `DANA_EXTERNAL_STORE_ID` (opsional, ID Shop dari portal DANA — wajib
  agar QRIS muncul di Hosted Checkout) / `DANA_NOTIFY_PATH` (opsional,
  default `/api/tinulung/wallet/dana-notify` — harus sama persis dengan
  callbackUrl yang didaftarkan di dashboard DANA) — kredensial DANA untuk
  top-up. Tanpa merchant/client/private key, POST /wallet dengan
  `gateway: 'dana'` menjawab 503 GATEWAY_NOT_CONFIGURED.
- Migrasi `db/migrations/005_tinulung_gateway_topups.sql` (tabel top-up
  gateway; lihat header migrasi) BELUM DIJALANKAN ke VPS — jalankan
  setelah disetujui pemilik, sebelum deploy kode ini. Tanpa migrasi ini:
  POST /wallet dengan `gateway` menjawab 503
  GATEWAY_TOPUP_TABLE_MISSING, callback Duitku menjawab 503 yang sama,
  dan notifikasi DANA menjawab 500 `5005601` (saldo tidak dikredit;
  notifikasi tercatat di log server untuk rekonsiliasi manual).
- `TINULUNG_OTP_PROVIDER` — `whatsapp` (default) atau `log` (dev saja:
  kode hanya ke console server, JANGAN di produksi).
- `MC_WA_NOW_API_KEY` / `MC_WA_NOW_PROJECT_ID` / `MC_WA_NOW_TEMPLATE_ID`
  (atau `TINULUNG_WA_NOW_*`) — kredensial MessageCentral WhatsAppNow
  untuk OTP. Bila kosong, dibaca dari tabel `settings` DB Bakulanku, key
  `messagecentral_settings` (diisi pemilik di Kelola Toko) — DB yang sama.
  Tanpa API key, POST /auth/otp/request menjawab 503 OTP_NOT_CONFIGURED.
- `TINULUNG_GOOGLE_CLIENT_ID` — Client ID Google (default: Client ID
  "Tinulung Dashboard Web" yang sudah dipakai klien).
- `TINULUNG_REALTIME_PROVIDER` — `pusher` untuk WebSocket realtime, atau
  kosong = polling cerdas saja (tanpa WebSocket). Bila `pusher`, wajib
  juga `PUSHER_APP_ID` / `PUSHER_KEY` / `PUSHER_SECRET` /
  `PUSHER_CLUSTER` (default `ap1` = Singapura). Key Pusher bersifat
  publik; secret HANYA di server (dipakai menandatangani langganan
  channel + publish REST). Tanpa kredensial ini, chat & tracking tetap
  jalan lewat polling `/events` — tidak ada yang pura-pura "live".
- Migrasi `db/migrations/004_tinulung_earnings_docs_storage.sql` (pendapatan
  driver dari ledger, review dokumen per-dokumen + turunan status driver,
  storage file dokumen bytea, perbaikan bug `entry_type` ledger — lihat
  header migrasi) BELUM DIJALANKAN ke VPS — jalankan setelah disetujui
  pemilik, sebelum deploy kode ini. Tanpa migrasi ini: endpoint earnings
  + overview + wallet/transactions menjawab 500 (fungsi/kolom belum ada),
  upload file menjawab 500 (kolom/tabel file belum ada), dan INSERT ledger
  (pay/top-up/refund) tetap GAGAL karena `entry_type` NOT NULL tanpa
  default (bug yang diperbaiki insertLedger() + migrasi ini; tabel live
  masih 0 baris per 10 Des 2026).
- Migrasi `db/migrations/003_tinulung_realtime_events.sql` (outbox event
  realtime + perbaikan kolom chat `message`) BELUM DIJALANKAN ke VPS —
  jalankan setelah disetujui pemilik, sebelum deploy kode ini (tanpa
  tabel itu, publish tetap jalan tapi polling `/events` memakai fallback
  sintesis dari chat + snapshot).
- Migrasi `db/migrations/002_tinulung_auth_sessions_otp.sql` (users,
  sessions, otp_codes) BELUM DIJALANKAN ke VPS — jalankan setelah
  disetujui pemilik, sebelum deploy kode ini (tanpa tabel itu semua
  endpoint auth menjawab 503).

## Endpoint

| Metode & path | Auth | Keterangan |
|---|---|---|
| POST `/api/tinulung/auth/otp/request` | publik | Minta OTP HP { phone } → { phone termasker, channel, expires_in }. TIDAK PERNAH berisi kode. Cooldown 60 dtk, maks 5x/jam. |
| POST `/api/tinulung/auth/otp/verify` | publik | { phone, code, name? } → sesi cookie + { user }. DRIVER bila nomor terdaftar sebagai driver, bila tidak CUSTOMER. Kode sekali pakai, maks 5 percobaan. |
| POST `/api/tinulung/auth/google` | publik | { id_token } → sesi cookie + { user }. id_token diverifikasi ke Google di server (aud/iss/exp). |
| POST `/api/tinulung/auth/email` | publik | { mode: masuk/daftar, email, password, name?, phone? } → sesi cookie + { user }. Kata sandi scrypt, min 8 karakter. |
| POST `/api/tinulung/auth/admin` | publik + PIN | { pin } → sesi ADMIN cookie. PIN dicek ke env TINULUNG_ADMIN_PIN. |
| GET `/api/tinulung/auth/me` | sesi | Profil sesi saat ini. |
| POST `/api/tinulung/auth/refresh` | cookie refresh | Rotasi refresh token → sesi baru (access 60 mnt + refresh baru 30 hari). |
| POST `/api/tinulung/auth/logout` | sesi | Cabut sesi + hapus cookie. |
| GET `/api/tinulung/tariffs` | publik | Tarif aktif: label + total contoh 5 km. Tanpa base/per_km. |
| GET `/api/tinulung/admin/tariff` | admin | Semua konfigurasi tarif (rincian lengkap). |
| POST `/api/tinulung/admin/tariff` | admin | Ubah base/per_km/minimum/ambang tingkat/per_km setelah ambang/is_active per service_key. Surge dipaksa 1.00, komisi dipaksa 5%. |
| POST `/api/tinulung/orders` | pelanggan | Buat order (status SEARCHING, fare_snapshot, state log). |
| GET `/api/tinulung/orders?customer_id=&status=` | pelanggan | Order milik sendiri, paginasi. |
| GET `/api/tinulung/orders/[id]` | pemilik/driver/admin | Detail; HP termasker; tanpa info pendapatan driver; menyertakan `driver_location` (posisi terakhir + kesegaran GPS) — pelanggan hanya saat trip aktif. |
| GET `/api/tinulung/orders/[id]/events?since=` | pemilik/driver/admin | Polling cerdas: event `chat:message` / `order:status` / `location:update` sejak `since` + snapshot status & `driver_location`. Dipakai fallback bila WS mati. |
| GET `/api/tinulung/realtime/config` | sesi | Konfigurasi realtime klien: `{ provider, enabled, pusher: { key, cluster } }` (secret tidak pernah keluar). |
| POST `/api/tinulung/realtime/auth` | sesi + pihak order | Otorisasi channel privat Pusher `{ socket_id, channel_name }` → `{ auth }`. Sesi tidak sah / bukan pihak order → 401/403. Tanpa env Pusher → 503. |
| PATCH `/api/tinulung/orders/[id]` | pemilik/driver/admin | Transisi status + optimistic locking `version` (mismatch → 409). |
| POST `/api/tinulung/orders/[id]/cancel` | pemilik/driver/admin | Batal + refund penuh bila dibayar Saldo (`refund:<order_id>`). |
| POST `/api/tinulung/dispatch` | pemilik/admin | Cari driver (radius 1500→3000→5000 m, offer 30 dtk). |
| POST `/api/tinulung/dispatch/[attemptId]/respond` | driver | ACCEPT/REJECT; double-accept → 409; kandidat habis → tetap SEARCHING. |
| POST `/api/tinulung/drivers` | publik | Daftar driver (PENDING). HP dinormalisasi E.164 +62. |
| GET `/api/tinulung/drivers?id=` | driver sendiri/admin | Profil driver. |
| GET `/api/tinulung/drivers/me/earnings` | driver | Pendapatan dari ledger `DRIVER_PAYABLE:<id>` (total/hari ini/bulan ini + mutasi, paginasi). Hanya driver; penumpang tidak bisa. Penarikan belum tersedia (`payout_available: false`). |
| GET `/api/tinulung/drivers/[id]/documents` | driver sendiri/admin | Status dokumen (semua baris + terbaru per jenis + alasan penolakan). |
| POST `/api/tinulung/drivers/[id]/documents` | driver/admin | Upload file LANGSUNG (multipart JPG/PNG/WebP/PDF maks 5 MB, bytea Postgres) atau metadata JSON `{ doc_type, file_url }` (kompat lama). Status awal PENDING; upload ulang → PENDING lagi. |
| GET `/api/tinulung/drivers/[id]/documents/[docId]/file` | driver sendiri/admin | Unduh file (bukan URL publik; dokumen lama dialihkan ke file_url). |
| GET `/api/tinulung/admin/overview` | admin | Ringkasan server: order hari ini/per status, order aktif, driver (total/online/pending/disetujui/ditangguhkan/dokumen menunggu), SOS terbuka, pendapatan platform hari ini+total, pelanggan, total saldo dompet. |
| GET `/api/tinulung/admin/drivers/[id]/documents` | admin | Dokumen lengkap satu driver + ringkasan terbaru per jenis. |
| POST `/api/tinulung/admin/drivers/[id]/documents/[docId]/review` | admin | Review PER DOKUMEN `{ status: APPROVED\|REJECTED\|EXPIRED, reason? }` — REJECTED wajib alasan. Status driver diturunkan otomatis (semua 4 wajib APPROVED → APPROVED; ada wajib REJECTED → REJECTED; selain itu PENDING; SUSPENDED tidak disentuh). |
| POST `/api/tinulung/admin/drivers/[id]/approve` | admin | DEPRECATED — menolak (409) bila dokumen wajib belum lengkap; pakai review per-dokumen. |
| POST `/api/tinulung/admin/drivers/[id]/reject` | admin | DEPRECATED — reason tidak disimpan; pakai review per-dokumen. |
| POST `/api/tinulung/drivers/[id]/location` | driver/admin | Update GPS + is_online; bila driver punya order aktif, posisi diteruskan sebagai `location:update` realtime ke pelanggan order itu. |
| GET `/api/tinulung/drivers/[id]/location` | driver/admin | Kesegaran GPS: FRESH <15 dtk / STALE <5 mnt / EXPIRED. |
| GET `/api/tinulung/admin/drivers?status=` | admin | Daftar driver (default PENDING) + ringkasan dokumen. |
| POST `/api/tinulung/admin/drivers/[id]/suspend` | admin | → SUSPENDED (+ offline). Masih berlaku (tindakan manual; turunan dokumen tidak membukanya). |
| GET `/api/tinulung/admin/orders?status=` | admin | Order live (SEARCHING/ASSIGNED/ARRIVED/IN_TRIP). |
| GET `/api/tinulung/admin/sos?status=` | admin | SOS (default OPEN). |
| POST `/api/tinulung/admin/sos/[id]/resolve` | admin | SOS → RESOLVED. |
| GET `/api/tinulung/wallet?customer_id=` | pelanggan | Saldo dari ledger `CUSTOMER_WALLET:<id>`. |
| GET `/api/tinulung/wallet/transactions` | pelanggan (+admin ?customer_id=) | Riwayat mutasi dompet dari server (ledger akun sendiri, paginasi, `?ref_type=PAYMENT\|REFUND\|TOPUP`). |
| POST `/api/tinulung/wallet` | pelanggan | Top-up → `PENDING_GATEWAY`; dengan `{ gateway: 'duitku'\|'dana' }` dibuat invoice gateway + `payment_url` (migrasi 005). Tanpa gateway: niat net-nol saja. |
| POST `/api/tinulung/wallet/duitku-callback` | Duitku (publik) | Callback form-urlencoded, verifikasi MD5; `resultCode 00` → kredit saldo idempoten (`topup:<merchant_order_id>`). Signature gagal → 403, saldo tidak berubah. |
| POST `/api/tinulung/wallet/dana-notify` | DANA (publik) | Notifikasi JSON, verifikasi SNAP RSA atas body mentah; `latestTransactionStatus 00` → kredit saldo idempoten; jumlah notifikasi harus sama dengan amount tercatat. Signature gagal → 401 `4015600`. |
| POST `/api/tinulung/wallet/pay` | pelanggan | Bayar order COMPLETED dari saldo; bagi 95/5; idempotency `pay:<order_id>`. |
| POST `/api/tinulung/ratings` | pelanggan/driver | Rating order COMPLETED (1–5, satu/orang/order, tanpa nilai diri sendiri). |
| GET `/api/tinulung/ratings?driver_id=` | publik | Rata-rata + jumlah rating driver, tanpa nama reviewer. |
| GET/POST `/api/tinulung/orders/[id]/chat` | pemilik/driver | Chat hanya saat ASSIGNED/ARRIVED/IN_TRIP; POST menerbitkan `chat:message` realtime. GET menerima `?since=` (hanya pesan baru). |
| POST `/api/tinulung/sos` | pelanggan/driver | Buat SOS alert (OPEN). |
| GET `/api/tinulung/sos?user_id=` | pelanggan/driver | SOS milik sendiri. |
| GET `/api/tinulung/rides/history?status=` | pelanggan/driver/admin | Riwayat per peran + paginasi, anti-IDOR. |

## Auth (sesi backend — migrasi 002, 10 Des 2026)

- Sesi server-side di `tinulung_sessions`: token acak 32 byte, yang
  disimpan hanya HASH SHA-256; token dikirim sebagai cookie httpOnly
  `tinulung_session` (access 60 mnt) + `tinulung_refresh` (30 hari,
  dirotasi tiap refresh). localStorage BUKAN bukti login.
- Header klaim lama `x-tinulung-user` / `x-tinulung-driver` /
  `x-admin-pin` TIDAK LAGI diterima route mana pun.
- RBAC: CUSTOMER / DRIVER / ADMIN. Driver: sesi membawa `driver_id`
  (uuid tinulung_drivers) untuk anti-IDOR.
- Identitas kanonis pelanggan = `tinulung_users.id` (uuid, disimpan
  sebagai TEXT di `tinulung_orders.customer_id`). Order lama yang
  customer_id-nya masih email (era localStorage) TIDAK otomatis
  berpindah pemilik — riwayat order lama tidak terlihat setelah
  migrasi ke sesi; saldo ledger lama berbasis email juga tidak ikut
  pindah (saldo dashboard masih localStorage, top-up gateway belum
  live — dampak terbatas).
- Akun lokal lama (hanya di localStorage perangkat) harus daftar ulang
  lewat POST /auth/email atau masuk Google/OTP — kata sandi lama tidak
  pernah tersimpan di server.
- Driver: pendaftaran (POST /drivers) TIDAK membuat sesi; masuk lewat
  /driver/masuk (OTP HP). Bila nomor HP driver dipakai login OTP,
  sesi berperan DRIVER; driver yang mau memesan sebagai pelanggan
  memakai login Google/email (akun terpisah).
- OTP HP: 6 digit, hash SHA-256, 5 menit, maks 5 percobaan/kode,
  cooldown 60 dtk, 5x minta/jam, 10x verifikasi gagal/jam. Provider
  WhatsApp Bakulanku (MessageCentral WhatsAppNow, template
  `bakulan_otp`) — TANPA fallback SMS. Status template di Meta
  bertentangan di catatan (LIVE 6 Des vs FAILED 3–4 Des): sampai
  pengiriman pertama terverifikasi live, OTP HP dianggap BELUM
  TERBUKTI jalan; Google + email tetap jalur utama.
- Reset kata sandi (migrasi 007, 10 Des 2026 — BELUM dijalankan ke VPS):
  3 langkah lewat `POST /auth/password-reset/request` (identifier =
  email ATAU nomor HP; respons SELALU generik, anti-enumerasi akun),
  `/verify` (OTP purpose `PASSWORD_RESET`, 6 digit, 5 menit — kode
  login TIDAK bisa dipakai reset), `/confirm` (token reset acak 32
  byte, hanya HASH di `tinulung_password_reset_tokens`, 15 menit,
  sekali pakai). Kata sandi baru divalidasi di server (min 8, cocok
  dengan konfirmasi, tidak sama dengan lama) lalu `password_hash`
  diganti (scrypt) dan SEMUA sesi akun dicabut dalam satu transaksi.
  Akun tanpa nomor HP terdaftar (mis. Google-only) tidak bisa reset
  lewat jalur ini — butuh nomor HP terdaftar. Token reset hanya di
  state komponen (bukan localStorage); tidak ada sesi baru yang dibuat
  — pengguna masuk lagi lewat /masuk.

## Aturan bisnis yang ditegakkan

- Tarif: BERTINGKAT di bawah Gojek (10 Des 2026, menggantikan tarif
  bertingkat 008 yang masih lebih mahal dari Gojek di 5 dan 10 km) —
  10 km pertama: Motor Rp5.000+Rp2.250/km, Mobil Hemat Rp11.000+Rp3.900/km;
  setelah 10 km: Motor Rp2.100/km, Mobil Hemat Rp3.600/km. Mobil XL 1,2×
  total Hemat (setelah 10 km Rp4.320/km), Delivery Motor 60% total Motor
  (DIPUTUSKAN 10 Des 2026, diubah dari 70% supaya di bawah GoSend Madiun
  Rp2.000/km min Rp10.000: dasar Rp3.000+Rp1.350/km, setelah 10 km
  Rp1.260/km), Delivery Mobil 75% total Hemat (setelah 10 km
  Rp2.700/km; sudah di bawah GoSend Car, tidak berubah). Ongkir T-Food
  terdefinisi (dasar Rp3.000+Rp1.800/km, setelah 10 km Rp1.600/km; di bawah
  GoFood Madiun) tapi is_active = false — layanan tetap "Segera", order
  T-Food ditolak server (NO_TARIFF) sampai merchant diluncurkan. Surge
  selalu 1.00.
- Layanan baru prioritas tinggi Gojek (DIPUTUSKAN 10 Des 2026, migrasi
  011): T-Bike Comfort = 1,05× total T-Bike (dasar Rp5.250+Rp2.363/km,
  setelah 10 km Rp2.205/km — dibulatkan dari 1,05x persis, selisih maks
  Rp5); dispatch hanya ke driver MOTOR + vehicle_category 'comfort'.
  T-Delivere Hemat (Same Day) = 70% total Delivery Motor (dasar
  Rp2.100+Rp945/km, setelah 10 km Rp882/km) dengan batas WAJIB maks 5 kg
  dan maks 15 km (ditegakkan API order; tanpa batching di v1). T-Mart:
  ongkir = tarif Delivery Motor. T-Shop: ongkir = tarif Delivery Motor +
  biaya belanja Rp5.000 (dasar Rp8.000). Harga barang T-Mart/T-Shop
  dibayar pelanggan ke driver saat barang diterima (tunai, v1).
- Bagi hasil 95% driver / 5% Bakulanku; aritmetika integer Rupiah
  (platform = total − driver, tanpa selisih Rp1).
- Ke pelanggan TIDAK PERNAH dikirim: base_fare/per_km_rate, info pendapatan
  driver, pembagian 95/5. Nomor HP selalu termasker (`+62812****0987`).
- State machine: SEARCHING→ASSIGNED→ARRIVED→IN_TRIP→COMPLETED,
  CANCELLED dari SEARCHING/ASSIGNED/ARRIVED. Tiap transisi → `order_state_logs`.
- Dispatch: driver APPROVED + 4 dokumen APPROVED & belum kedaluwarsa +
  online + GPS FRESH (<15 dtk) + tanpa order aktif. Ranking ETA→jarak→
  kesegaran GPS→lama idle→driver id. Offer 30 detik. T-Bike Comfort
  hanya ke driver MOTOR + vehicle_category 'comfort' (migrasi 011).
- Ledger adalah sumber kebenaran saldo/pendapatan (bukan kolom saldo).
  Idempotency: `pay:<order_id>`, `refund:<order_id>`, top-up dari klien.
- Tidak ada data demo di kode mana pun.

## Belum live / TODO

1. **Gateway top-up — SELESAI di kode, BELUM BISA live (menunggu
   aktivasi).** `POST /wallet { gateway: 'duitku'|'dana' }` membuat baris
   `tinulung_gateway_topups` (migrasi 005) + invoice gateway (Duitku Pop /
   DANA Hosted Checkout) dan menjawab `payment_url`. Saldo HANYA bertambah
   lewat callback/notifikasi yang signature-nya terverifikasi:
   `POST /wallet/duitku-callback` (MD5, pola Bakulanku lib/duitku.js) dan
   `POST /wallet/dana-notify` (SNAP RSA, pola Bakulanku lib/dana.js) —
   keduanya idempoten (`topup:<merchant_order_id>`, hanya bila PENDING;
   yang dikredit = amount tercatat di DB). Tanpa `gateway`, perilaku lama
   tetap: niat net-nol `PENDING_GATEWAY` tanpa invoice. Yang masih
   menunggu: (a) jalankan migrasi 005 ke VPS; (b) aktivasi Duitku
   Production D26145 (masih Inactive) + isi env DUITKU_MERCHANT_CODE /
   DUITKU_API_KEY / DUITKU_MODE; (c) Go Live DANA (masih Production
   Testing) + isi env DANA_MERCHANT_ID / DANA_CLIENT_ID /
   DANA_PRIVATE_KEY / DANA_PUBLIC_KEY (+ DANA_EXTERNAL_STORE_ID bila ada)
   dan daftarkan callbackUrl persis `/api/tinulung/wallet/dana-notify`;
   (d) halaman Dompet masih simulasi lokal — sambungkan tombol top-up ke
   POST /wallet + arahkan ke `payment_url` setelah (a)–(c) beres.
2. **WebSocket realtime — SELESAI di kode, BUTUH KREDENSIAL PUSHER
   untuk benar-benar live.** Arsitektur (jujur soal batas Vercel):
   serverless Next.js TIDAK BISA memegang koneksi WebSocket sendiri,
   jadi dipakai Pusher Channels: browser buka WSS ke Pusher; server
   hanya menandatangani langganan channel privat `private-order-<id>`
   (POST /realtime/auth — sesi backend + pihak order diverifikasi) dan
   menerbitkan event lewat Pusher REST API (tanpa dependensi baru).
   Event: `chat:message` (POST chat), `order:status` (PATCH status /
   cancel / dispatch ACCEPT), `location:update` (POST lokasi driver).
   Klien: `useTinulungRealtime` (app/lib/tinulung-realtime-client.js) —
   bila Pusher belum dikonfigurasi / WS gagal, otomatis polling cerdas
   ke `/orders/[id]/events?since=` dan UI menulis "Diperbarui berkala".
   Yang masih menunggu: (a) akun Pusher + env `TINULUNG_REALTIME_PROVIDER=pusher`,
   `PUSHER_APP_ID/KEY/SECRET/CLUSTER` di Vercel; (b) jalankan migrasi
   003 ke VPS (outbox event; tanpa itu polling memakai fallback
   sintesis); (c) driver mengirim GPS otomatis tiap 10 detik selama
   trip aktif (sudah di kode dashboard driver — butuh izin lokasi +
   dashboard tetap terbuka di HP driver).
3. **OTP login HP — SELESAI di kode, BELUM TERBUKTI live** — sesi
   backend (cookie httpOnly) + OTP WhatsApp (`bakulan_otp`) sudah
   dibangun (migrasi 002 + /api/tinulung/auth/*). Yang masih menunggu:
   (a) jalankan migrasi 002 ke VPS setelah disetujui; (b) verifikasi
   pengiriman WhatsApp pertama secara live (status template di Meta
   bertentangan di catatan — LIVE 6 Des vs FAILED 3–4 Des); bila
   kirim gagal, endpoint menjawab 502 OTP_SEND_FAILED dan pemilik
   memeriksa console MessageCentral/Meta; (c) kredensial WhatsAppNow
   (API key) harus ada di settings `messagecentral_settings` atau env
   MC_WA_NOW_API_KEY — bila kosong, OTP menjawab 503.
4. **Upload file dokumen** — endpoint dokumen hanya menerima metadata
   (`file_url`); storage file biner belum diputuskan.
5. **Skema DB** dibuat paralel (tabel `tinulung_*`): nama tabel/kolom yang
   dipakai kode ini mengikuti kontrak tugas; bila skema akhir berbeda
   (mis. nama kolom state log), sesuaikan `tinulung-helpers.js` /
   `tinulung-dispatch.js` di satu tempat. Kolom yang diasumsikan:
   orders (customer_name/phone, pickup/destination _address/_lat/_lng,
   distance_km, duration_min, fare_snapshot, total_fare, payment_method,
   driver_id, cancelled_at, version), order_state_logs
   (order_id, from_status, to_status, actor_id, actor_role, note),
   tariff_configurations (service_key, base_fare, per_km_rate,
   tier_threshold_km, per_km_rate_after_tier,
   per_minute_rate, minimum_fare, platform_commission_percent,
   surge_multiplier, is_active), drivers (name, phone, email, vehicle_type,
   vehicle_brand, vehicle_plate, status, is_online, last_lat/lng,
   last_location_at, last_idle_at, rating_avg/count), driver_documents
   (driver_id, doc_type, file_url, status, expires_at), dispatch_attempts
   (order_id, driver_id, status, offered_at, responded_at, expires_at),
   ledger_entries (account, ref_type, ref_id, debit, credit,
   idempotency_key unique, description), ratings (order_id, reviewer_id,
   reviewer_role, reviewee_id, stars, tags, comment, tip), chat_messages
   (order_id, sender_id, sender_role, receiver_id, message, is_read),
   sos_alerts (user_id, user_role, order_id, lat, lng, status, resolved_at).
6. **Pembayaran Tunai/QRIS di lapangan** belum ditindaklanjuti di backend
   (QRIS butuh gateway; tunai: komisi dipotong dari saldo driver — belum
   diimplementasikan, mengikuti pola Kawai).
7. Peta memakai TomTom Maps (MapLibre + tile TomTom + Search API +
   Routing API v1, `app/lib/tomtom.js`, key browser
   `NEXT_PUBLIC_TOMTOM_API_KEY`); jarak rute dihitung klien (TomTom,
   travelMode=car) dan dikirim sebagai `distance_km` saat buat order —
   server tidak memanggil ulang TomTom. CATATAN: SDK TomTom 6.x sudah
   ditarik (404 sejak 1 Feb 2026), jadi peta dirender MapLibre +
   tile TomTom (mesin yang sama dengan SDK TomTom baru).
