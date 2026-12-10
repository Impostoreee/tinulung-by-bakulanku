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
- `TINULUNG_ADMIN_PIN` — PIN admin. Bila belum diset, endpoint admin menjawab
  `503 ADMIN_NOT_CONFIGURED` (bukan 401). Jangan hardcode kredensial.

## Endpoint

| Metode & path | Auth | Keterangan |
|---|---|---|
| GET `/api/tinulung/tariffs` | publik | Tarif aktif: label + total contoh 5 km. Tanpa base/per_km. |
| GET `/api/tinulung/admin/tariff` | admin | Semua konfigurasi tarif (rincian lengkap). |
| POST `/api/tinulung/admin/tariff` | admin | Ubah base/per_km/minimum/is_active per service_key. Surge dipaksa 1.00, komisi dipaksa 5%. |
| POST `/api/tinulung/orders` | pelanggan | Buat order (status SEARCHING, fare_snapshot, state log). |
| GET `/api/tinulung/orders?customer_id=&status=` | pelanggan | Order milik sendiri, paginasi. |
| GET `/api/tinulung/orders/[id]` | pemilik/driver/admin | Detail; HP termasker; tanpa info pendapatan driver. |
| PATCH `/api/tinulung/orders/[id]` | pemilik/driver/admin | Transisi status + optimistic locking `version` (mismatch → 409). |
| POST `/api/tinulung/orders/[id]/cancel` | pemilik/driver/admin | Batal + refund penuh bila dibayar Saldo (`refund:<order_id>`). |
| POST `/api/tinulung/dispatch` | pemilik/admin | Cari driver (radius 1500→3000→5000 m, offer 30 dtk). |
| POST `/api/tinulung/dispatch/[attemptId]/respond` | driver | ACCEPT/REJECT; double-accept → 409; kandidat habis → tetap SEARCHING. |
| POST `/api/tinulung/drivers` | publik | Daftar driver (PENDING). HP dinormalisasi E.164 +62. |
| GET `/api/tinulung/drivers?id=` | driver sendiri/admin | Profil driver. |
| POST `/api/tinulung/drivers/[id]/documents` | driver/admin | Metadata dokumen (KTP/SIM/STNK/FOTO_KENDARAAN/SKCK), status PENDING. |
| POST `/api/tinulung/drivers/[id]/location` | driver/admin | Update GPS + is_online. |
| GET `/api/tinulung/drivers/[id]/location` | driver/admin | Kesegaran GPS: FRESH <15 dtk / STALE <5 mnt / EXPIRED. |
| GET `/api/tinulung/admin/drivers?status=` | admin | Daftar driver (default PENDING) + ringkasan dokumen. |
| POST `/api/tinulung/admin/drivers/[id]/approve` | admin | PENDING → APPROVED. |
| POST `/api/tinulung/admin/drivers/[id]/reject` | admin | → REJECTED (+ offline). |
| POST `/api/tinulung/admin/drivers/[id]/suspend` | admin | → SUSPENDED (+ offline). |
| GET `/api/tinulung/admin/orders?status=` | admin | Order live (SEARCHING/ASSIGNED/ARRIVED/IN_TRIP). |
| GET `/api/tinulung/admin/sos?status=` | admin | SOS (default OPEN). |
| POST `/api/tinulung/admin/sos/[id]/resolve` | admin | SOS → RESOLVED. |
| GET `/api/tinulung/wallet?customer_id=` | pelanggan | Saldo dari ledger `CUSTOMER_WALLET:<id>`. |
| POST `/api/tinulung/wallet` | pelanggan | Top-up → `PENDING_GATEWAY` (lihat bawah). |
| POST `/api/tinulung/wallet/pay` | pelanggan | Bayar order COMPLETED dari saldo; bagi 95/5; idempotency `pay:<order_id>`. |
| POST `/api/tinulung/ratings` | pelanggan/driver | Rating order COMPLETED (1–5, satu/orang/order, tanpa nilai diri sendiri). |
| GET `/api/tinulung/ratings?driver_id=` | publik | Rata-rata + jumlah rating driver, tanpa nama reviewer. |
| GET/POST `/api/tinulung/orders/[id]/chat` | pemilik/driver | Chat hanya saat ASSIGNED/ARRIVED/IN_TRIP; polling (bukan WebSocket). |
| POST `/api/tinulung/sos` | pelanggan/driver | Buat SOS alert (OPEN). |
| GET `/api/tinulung/sos?user_id=` | pelanggan/driver | SOS milik sendiri. |
| GET `/api/tinulung/rides/history?status=` | pelanggan/driver/admin | Riwayat per peran + paginasi, anti-IDOR. |

## Auth (sementara — baca `app/lib/tinulung-auth.js`)

- Pelanggan: header `x-tinulung-user: {"id","name","phone"}`.
- Driver: header `x-tinulung-driver: {"id","name"}`.
- Admin: header `x-admin-pin` = env `TINULUNG_ADMIN_PIN`.

## Aturan bisnis yang ditegakkan

- Tarif: rumus Nujek ×80% (Motor Rp6.160+Rp2.640/km, Mobil Hemat
  Rp11.440+Rp6.160/km, Mobil XL 1,2× Hemat, Delivery Motor 70% Motor,
  Delivery Mobil 75% Mobil Hemat). T-Food belum punya tarif. Surge selalu 1.00.
- Bagi hasil 95% driver / 5% Bakulanku; aritmetika integer Rupiah
  (platform = total − driver, tanpa selisih Rp1).
- Ke pelanggan TIDAK PERNAH dikirim: base_fare/per_km_rate, info pendapatan
  driver, pembagian 95/5. Nomor HP selalu termasker (`+62812****0987`).
- State machine: SEARCHING→ASSIGNED→ARRIVED→IN_TRIP→COMPLETED,
  CANCELLED dari SEARCHING/ASSIGNED/ARRIVED. Tiap transisi → `order_state_logs`.
- Dispatch: driver APPROVED + 4 dokumen APPROVED & belum kedaluwarsa +
  online + GPS FRESH (<15 dtk) + tanpa order aktif. Ranking ETA→jarak→
  kesegaran GPS→lama idle→driver id. Offer 30 detik.
- Ledger adalah sumber kebenaran saldo/pendapatan (bukan kolom saldo).
  Idempotency: `pay:<order_id>`, `refund:<order_id>`, top-up dari klien.
- Tidak ada data demo di kode mana pun.

## Belum live / TODO

1. **Gateway top-up belum terhubung** (Duitku/DANA/QRIS). `POST /wallet`
   hanya mencatat niat (entri ledger net-nol, `PENDING_GATEWAY`) — saldo
   TIDAK bertambah dan respons tidak mengklaim pembayaran berhasil.
2. **WebSocket realtime ditunda** — chat & tracking lokasi memakai polling
   GET berkala; belum ada `chat:message` / `order:status` / `location:update`.
3. **OTP login HP belum ada** — auth masih header klaim dari localStorage
   dashboard. TODO: sesi backend (JWT HttpOnly / sesi DB) + OTP WhatsApp
   (`bakulan_otp`) sebelum go-live; anti-IDOR sudah diterapkan di semua route.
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
7. Peta tetap OpenStreetMap (Leaflet + Nominatim + OSRM, `app/lib/osm.js`);
   jarak rute dihitung klien (OSRM) dan dikirim sebagai `distance_km` saat
   buat order — server tidak memanggil ulang OSRM.
