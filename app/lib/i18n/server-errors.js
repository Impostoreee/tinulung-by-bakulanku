// Kamus pesan error server Tinulung (i18n, batch kedua, 10 Des 2026).
// Satu-satunya kamus untuk teks respons API yang dilihat pengguna
// (error/message di route app/api/tinulung/**). Semua kunci berawalan
// "srv." supaya tidak bentrok dengan kamus batch pertama
// (auth/home/order/dashboard/help/common) maupun kamus admin ("adm.").
// Dipakai route handler lewat serverErr(lang, key, vars) — bahasa dibaca
// dari cookie 'tinulung-lang' lewat getServerLang() (app/lib/i18n/server).
//
// JANGAN terjemahkan: nama merek/layanan (Tinulung, Bakulanku, T-Bike,
// T-Car, T-Delivere, T-Mart, T-Shop, T-Food, Saldo Bakulanku,
// Poin Tinulung), tarif/Rp, nama tempat/orang, kode promo, dan kode
// status mentah (SEARCHING, COMPLETED, APPROVED, ...). Nilai `code`
// respons error TIDAK PERNAH diubah — hanya teksnya.
//
// Pesan yang asalnya dari lib yang tidak boleh diedit batch ini
// (tinulung-otp.js, tinulung-password-reset.js, tinulung-profile.js,
// tinulung-promos.js, tinulung-doc-storage.js, cancelOrderInTx di
// tinulung-helpers.js) dipetakan DI ROUTE-nya lewat kode error yang
// stabil (atau pesan persis untuk doc-storage) — lihat
// promoErrorMessage() dan serverErrForMessage() di bawah.
export const serverErrorDict = {
  id: {
    // ---- Auth: email / Google / logout / admin / refresh ----
    "srv.auth.mode_invalid": "mode harus 'masuk' atau 'daftar'.",
    "srv.auth.account_blocked": "Akun tidak dapat digunakan. Hubungi CS Tinulung.",
    "srv.fake_order.reason_required": "Pilih alasan laporan order palsu.",
    "srv.fake_order.reported": "Laporan diterima. Akun pelanggan tersebut telah diblokir.",
    "srv.fake_order.reported_ended":
      "Laporan diterima. Akun pelanggan tersebut telah diblokir dan order diakhiri — kamu bebas menerima order lain.",
    "srv.fake_order.reported_review":
      "Laporan diterima dan masuk antrean review admin. Akun pelanggan dibatasi sementara membuat pesanan.",
    "srv.fake_order.reported_ended_review":
      "Laporan diterima dan masuk antrean review admin. Order diakhiri — kamu bebas menerima order lain.",
    "srv.fake_order.order_restricted":
      "Akunmu sementara dibatasi membuat pesanan sampai {until} karena ada laporan yang sedang ditinjau. Hubungi CS Tinulung bila ini keliru.",
    "srv.fake_order.review_reason_required": "Alasan review wajib diisi.",
    "srv.fake_order.report_not_found": "Laporan tidak ditemukan.",
    "srv.driver_cancel.reason_required": "Alasan membatalkan order wajib diisi.",
    "srv.driver_cancel.too_late":
      "Perjalanan sudah berjalan, order tidak bisa dibatalkan. Bila ini order palsu, gunakan laporan order palsu.",
    "srv.driver_cancel.not_cancellable":
      "Order berstatus {status} tidak bisa dibatalkan driver.",
    "srv.driver_cancel.requeued":
      "Order dibatalkan dari kamu dan sedang dicarikan driver lain.",
    "srv.driver_cancel.cancelled_fallback":
      "Order dibatalkan. Saldo pelanggan dikembalikan bila sudah membayar dengan Saldo.",
    "srv.fake_order.unavailable": "Fitur laporan order palsu belum tersedia.",
    "srv.fake_order.unblock_reason_required": "Alasan membuka blokir wajib diisi.",
    "srv.fake_order.blocklist_not_found": "Data blokir tidak ditemukan.",
    "srv.auth.name_required": "name wajib diisi saat daftar.",
    "srv.auth.phone_invalid": "phone tidak valid (contoh: 812xxxx).",
    "srv.auth.signup_welcome": "Akun dibuat. Selamat datang di Tinulung.",
    "srv.auth.signin_ok": "Masuk berhasil.",
    "srv.auth.google_token_required": "id_token Google wajib diisi.",
    "srv.auth.google_token_invalid":
      "Token Google tidak valid atau sudah kedaluwarsa.",
    "srv.auth.google_link_failed": "Akun Google tidak bisa ditautkan.",
    "srv.auth.google_signin_ok": "Masuk dengan Google berhasil.",
    "srv.auth.google_email_mismatch":
      "Gunakan akun Google dengan email yang sama dengan akun ini.",
    "srv.auth.google_already_linked":
      "Akun Google ini sudah tertaut ke akun lain.",
    "srv.auth.google_link_unavailable": "Penautan Google belum tersedia.",
    "srv.auth.signout_ok": "Keluar berhasil.",
    "srv.auth.admin_not_configured":
      "Admin belum dikonfigurasi (env TINULUNG_ADMIN_PIN belum diset).",
    "srv.auth.admin_pin_wrong": "PIN admin salah.",
    "srv.auth.admin_signin_ok": "Masuk sebagai admin.",
    "srv.auth.refresh_invalid":
      "Sesi refresh tidak valid atau sudah berakhir. Masuk lagi.",
    "srv.auth.account_not_found": "Akun tidak ditemukan.",
    "srv.auth.security_unavailable":
      "Layanan keamanan akun belum tersedia.",
    "srv.auth.sessions_unavailable": "Riwayat masuk belum tersedia.",
    "srv.auth.phone_otp_unavailable":
      "Verifikasi nomor HP belum tersedia. Coba lagi nanti.",
    // Pesan dari tinulung-auth.js (loginByEmail + guard requireAuth,
    // tindak lanjut i18n 10 Des 2026) — bahasa dibaca dari cookie
    // 'tinulung-lang' lewat getServerLang() di dalam lib itu sendiri.
    "srv.auth.invalid_email": "Email tidak valid.",
    "srv.auth.invalid_password": "Kata sandi minimal 8 karakter.",
    "srv.auth.email_taken": "Email sudah terdaftar. Masuk saja.",
    "srv.auth.email_or_phone_taken": "Email atau nomor HP sudah terdaftar.",
    "srv.auth.invalid_credentials": "Email atau kata sandi salah.",
    "srv.auth.password_too_long": "Kata sandi maksimal 128 karakter.",
    "srv.auth.too_many_login_attempts":
      "Terlalu banyak percobaan masuk yang gagal. Coba lagi dalam {minutes} menit.",
    "srv.auth.google_link_conflict":
      "Email ini sudah terdaftar dengan cara masuk lain. Masuk dengan nomor HP atau kata sandi, lalu tautkan Google di Keamanan Akun.",
    "srv.auth.unauthorized":
      "Sesi tidak ditemukan atau sudah berakhir. Masuk dulu.",
    "srv.auth.forbidden":
      "Peran akun ini tidak diizinkan di endpoint ini.",
    "srv.auth.driver_not_linked":
      "Sesi driver ini belum tertaut ke profil driver. Daftar sebagai driver dulu.",
    // ---- OTP (pesan dari tinulung-otp.js, dipetakan lewat err.code) ----
    "srv.otp.invalid_purpose": "Purpose OTP tidak dikenal.",
    "srv.otp.invalid_phone":
      "Nomor HP tidak valid (contoh: 812xxxx atau +62812xxxx).",
    "srv.otp.too_many_requests":
      "Terlalu banyak permintaan kode. Coba lagi 1 jam lagi.",
    "srv.otp.cooldown": "Tunggu {wait} detik sebelum minta kode baru.",
    "srv.otp.not_configured":
      "Layanan kode OTP belum tersedia. Coba lagi nanti.",
    "srv.otp.send_failed":
      "Gagal mengirim kode OTP. Coba lagi sebentar lagi.",
    "srv.otp.invalid_body": "Nomor HP dan kode 6 digit wajib diisi.",
    "srv.otp.no_active_code": "Belum ada kode aktif. Minta kode baru.",
    "srv.otp.too_many_attempts":
      "Terlalu banyak percobaan salah. Minta kode baru.",
    "srv.otp.wrong_code": "Kode salah. Periksa lagi kode yang kamu terima.",
    "srv.otp.sent_whatsapp":
      "Kode OTP dikirim lewat WhatsApp. Berlaku 5 menit.",
    "srv.otp.signin_driver": "Masuk sebagai driver.",
    "srv.otp.signin_welcome": "Masuk berhasil. Selamat datang di Tinulung.",
    // ---- Reset kata sandi (pesan dari tinulung-password-reset.js) ----
    "srv.reset.request_generic":
      "Bila akun dengan email/nomor HP itu ada dan punya nomor HP terdaftar, kode reset dikirim lewat WhatsApp. Berlaku 5 menit.",
    "srv.reset.code_ok": "Kode benar. Masukkan kata sandi baru.",
    "srv.reset.password_changed":
      "Kata sandi berhasil diubah. Semua perangkat lain keluar otomatis — masuk lagi dengan kata sandi baru.",
    "srv.reset.invalid_token":
      "Token reset tidak valid atau sudah kedaluwarsa.",
    "srv.reset.password_too_short":
      "Kata sandi baru minimal 8 karakter.",
    "srv.reset.password_too_long":
      "Kata sandi baru terlalu panjang (maks 128 karakter).",
    "srv.reset.password_mismatch": "Konfirmasi kata sandi tidak cocok.",
    "srv.reset.password_same_as_old":
      "Kata sandi baru tidak boleh sama dengan kata sandi lama.",
    // ---- Profil (pesan dari tinulung-profile.js) ----
    "srv.profile.name_invalid":
      "Nama lengkap minimal 2 karakter (maks 100).",
    "srv.profile.nothing_to_update": "Tidak ada perubahan yang disimpan.",
    "srv.profile.account_not_found": "Akun tidak ditemukan. Masuk lagi.",
    "srv.profile.otp_required":
      "Masukkan kode verifikasi 6 digit yang dikirim ke nomor HP baru.",
    "srv.profile.phone_unchanged":
      "Nomor HP itu sudah terdaftar di akun ini.",
    "srv.profile.phone_taken": "Nomor HP itu sudah dipakai akun lain.",
    // ---- Order ----
    "srv.order.not_found": "Order tidak ditemukan.",
    "srv.order.forbidden_view": "Tidak berhak melihat order ini.",
    "srv.order.forbidden_edit": "Tidak berhak mengubah order ini.",
    "srv.order.forbidden_cancel": "Tidak berhak membatalkan order ini.",
    "srv.order.forbidden_own": "Hanya boleh melihat order milik sendiri.",
    "srv.order.id_required": "order_id wajib diisi.",
    "srv.order.invalid_service":
      "service_type/variant tidak dikenal atau belum punya tarif (T-Food masih Segera).",
    "srv.order.service_coming_soon":
      "{service} masih Coming Soon dan belum bisa dipesan. Saat ini yang tersedia T-Bike dan T-Car.",
    "srv.order.invalid_payment":
      "payment_method harus salah satu: {methods}.",
    "srv.order.qris_unavailable":
      "Pembayaran QRIS untuk order belum tersedia. Pilih Saldo Bakulanku atau Tunai.",
    "srv.order.active_limit":
      "Kamu masih punya {max} order aktif. Selesaikan atau batalkan salah satunya dulu sebelum membuat order baru.",
    "srv.order.rate_limited":
      "Terlalu banyak order dibuat dalam waktu singkat. Tunggu beberapa menit, lalu coba lagi.",
    "srv.order.total_too_large":
      "Total order terlalu besar untuk diproses. Kurangi jumlah item atau perkiraan harga barang, lalu coba lagi.",
    "srv.order.invalid_location":
      "pickup_lat/lng dan destination_lat/lng wajib angka koordinat valid.",
    "srv.order.invalid_address":
      "pickup_address dan destination_address wajib diisi.",
    "srv.order.invalid_stops":
      "stops wajib array (maks 5), tiap stop alamat + koordinat valid.",
    "srv.order.invalid_distance":
      "distance_km wajib angka > 0 (dihitung TomTom di klien).",
    "srv.order.goods_estimate_invalid": "goods_estimate harus angka >= 0.",
    "srv.order.duration_invalid": "duration_min harus angka bulat 1–10080 menit.",
    "srv.order.goods_estimate_required":
      "Perkiraan harga barang wajib diisi bila bayar pakai Saldo (ditahan di muka bersama ongkir).",
    "srv.order.goods_estimate_min":
      "Perkiraan harga barang minimal Rp{min} bila bayar pakai Saldo.",
    "srv.order.goods_price_required":
      "Harga barang sebenarnya belum diisi driver — isi dulu sebelum order diselesaikan.",
    "srv.order.goods_price_invalid": "goods_actual harus angka >= 0.",
    "srv.order.goods_price_status":
      "Harga barang hanya bisa diisi saat order berstatus {statuses}.",
    "srv.order.goods_price_not_shopping":
      "Harga barang hanya untuk order T-Mart/T-Shop.",
    "srv.order.weight_invalid": "package_weight_kg harus angka > 0.",
    "srv.order.dhemat_distance":
      "Delivery Hemat (Same Day) hanya untuk jarak maks. 15 km. Untuk jarak lebih jauh, pilih Delivery Motor.",
    "srv.order.distance_limit":
      "Layanan ini hanya untuk jarak maks. {max} km — demi keselamatan driver dan penumpang.",
    "srv.order.dhemat_weight_required":
      "Berat paket wajib diisi untuk Delivery Hemat (maks. 5 kg).",
    "srv.order.dhemat_weight_limit":
      "Delivery Hemat (Same Day) hanya untuk paket maks. 5 kg. Untuk paket lebih berat, pilih Delivery Motor.",
    "srv.order.store_name_required":
      "Nama toko wajib diisi (toko yang ditunjuk pelanggan).",
    "srv.order.shopping_list_required": "Daftar belanja wajib diisi.",
    "srv.order.guest_pair":
      "Nama dan nomor HP penumpang harus diisi berpasangan (keduanya diisi bila order untuk orang lain).",
    "srv.order.guest_phone": "Nomor HP penumpang minimal 9 digit angka.",
    "srv.order.scheduled_invalid":
      "scheduled_at harus tanggal yang valid (format ISO 8601).",
    "srv.order.scheduled_past": "Waktu penjemputan harus di masa depan.",
    "srv.order.scheduled_too_far":
      "Waktu penjemputan maksimal 30 hari ke depan.",
    "srv.order.no_tariff": "Layanan ini belum punya tarif.",
    "srv.order.patch_body_invalid":
      "Body wajib berisi to_status dan version (angka).",
    "srv.order.cannot_cancel_status":
      "Order {status} tidak bisa dibatalkan.",
    "srv.order.transition_invalid":
      "Transisi {from} -> {to} tidak diizinkan.",
    "srv.order.transition_forbidden_role":
      "Peranmu tidak berhak mengubah order ke status {to}.",
    "srv.order.distance_unreasonable":
      "Jarak perjalanan tidak masuk akal untuk titik jemput dan tujuan ini. Periksa lagi titik jemput/tujuan, lalu coba lagi.",
    "srv.order.idempotency_key_invalid":
      "idempotency_key wajib berupa UUID yang valid.",
    "srv.order.version_conflict":
      "Versi order sudah berubah (coba lagi dengan version terbaru).",
    "srv.order.version_conflict_send":
      "Versi order sudah berubah (kirim version {version} terbaru).",
    "srv.order.cannot_cancel": "Order ini tidak bisa dibatalkan.",
    "srv.order.cannot_cancel_merchant_accepted":
      "Pesanan sudah diterima warung dan sedang disiapkan, jadi tidak bisa dibatalkan sendiri. Hubungi CS Tinulung untuk bantuan.",
    "srv.order.changed_retry": "Order sudah berubah status (coba lagi).",
    "srv.order.photo_pickup_required":
      "Foto pesanan diambil wajib diunggah dulu sebelum mulai perjalanan (layanan {service}).",
    "srv.order.photo_delivery_required":
      "Foto pesanan diterima wajib diunggah dulu sebelum order diselesaikan (layanan {service}).",
    "srv.order.photo_type_invalid":
      "Jenis foto tidak valid (pakai PICKUP atau DELIVERY).",
    "srv.order.photo_not_required":
      "Foto bukti hanya untuk layanan T-Delivere, T-Shop, T-Mart, dan T-Food.",
    "srv.order.photo_wrong_status":
      "Foto {type} hanya bisa diunggah saat order berstatus {statuses}.",
    "srv.order.photo_driver_only":
      "Hanya driver yang ditugaskan ke order ini yang bisa mengunggah foto.",
    "srv.order.photo_file_required": "File foto wajib diunggah.",
    "srv.order.refund_full":
      "Pembayaran Saldo dikembalikan penuh ke dompet pelanggan.",
    "srv.order.refund_none_recorded":
      "Belum ada pembayaran Saldo yang tercatat, jadi tidak ada yang di-refund.",
    "srv.order.refund_none_cash":
      "Tidak ada refund (pembayaran Tunai/QRIS).",
    "srv.order.activate_wrong_status":
      "Order berstatus {status}, bukan Terjadwal — tidak diaktifkan.",
    "srv.order.activate_too_early":
      "Waktu penjemputan belum tiba — order belum diaktifkan.",
    // ---- Chat order ----
    "srv.chat.only_parties":
      "Chat hanya untuk pelanggan & driver order ini.",
    "srv.chat.closed":
      "Chat hanya aktif saat order {statuses} (status saat ini: {status}).",
    "srv.chat.message_required": "message wajib diisi.",
    "srv.chat.message_too_long": "message maksimal 2000 karakter.",
    "srv.chat.empty_message": "Pesan teks atau lampiran wajib diisi.",
    "srv.chat.blocked_phone":
      "Pesan tidak terkirim — nomor telepon tidak boleh dibagikan di chat.",
    "srv.chat.blocked_content":
      "Pesan tidak terkirim — pesan ini melanggar S&K Tinulung.",
    "srv.chat.realtime_on":
      "Realtime aktif (WebSocket via Pusher); polling hanya fallback.",
    "srv.chat.realtime_off":
      "Realtime belum dikonfigurasi — lakukan polling GET berkala (?since= untuk pesan baru).",
    // ---- Dispatch ----
    "srv.dispatch.only_owner":
      "Hanya pemilik order yang boleh memanggil dispatch.",
    "srv.dispatch.wrong_status":
      "Order sudah {status}, tidak lagi dicarikan driver.",
    "srv.dispatch.no_driver":
      "Belum ada driver layak di sekitar titik jemput. Order tetap SEARCHING.",
    "srv.dispatch.action_invalid": 'action harus "ACCEPT" atau "REJECT".',
    "srv.dispatch.offer_not_found": "Tawaran tidak ditemukan.",
    "srv.dispatch.offer_not_yours": "Tawaran ini bukan untuk Anda.",
    "srv.dispatch.offer_closed": "Tawaran sudah {status}.",
    "srv.dispatch.order_taken_status":
      "Order sudah {status} (diambil driver lain).",
    "srv.dispatch.order_taken": "Order sudah diambil driver lain.",
    "srv.dispatch.no_more_candidates":
      "Tidak ada kandidat lain. Order tetap SEARCHING.",
    "srv.dispatch.driver_not_approved":
      "Akun driver kamu belum disetujui, order tidak bisa diterima.",
    "srv.dispatch.driver_offline":
      "Kamu sedang OFFLINE. Aktifkan ONLINE dulu, lalu terima order lagi.",
    "srv.dispatch.vehicle_mismatch":
      "Kendaraanmu tidak cocok untuk layanan order ini.",
    "srv.dispatch.docs_incomplete":
      "Dokumen driver kamu belum lengkap atau sudah kedaluwarsa, order tidak bisa diterima.",
    "srv.dispatch.driver_busy":
      "Kamu masih punya trip aktif. Selesaikan trip itu dulu sebelum menerima order lain.",
    // ---- Push (notifikasi tawaran order, 11 Des 2026) ----
    "srv.push.not_configured":
      "Notifikasi push belum dikonfigurasi di server (kunci VAPID belum diisi).",
    "srv.push.subscription_invalid":
      "Data langganan push tidak valid (endpoint + kunci p256dh/auth wajib).",
    "srv.push.endpoint_required": "endpoint langganan push wajib diisi.",
    // ---- Driver ----
    "srv.driver.use_portal":
      "Akun ini akun driver. Masuk lewat portal driver di driver.tinulung.web.id.",
    "srv.driver.name_required": "name wajib diisi.",
    "srv.driver.phone_invalid":
      "phone wajib nomor HP Indonesia valid (cth. 812xxxx / +62812xxxx).",
    "srv.driver.email_invalid": "email tidak valid.",
    "srv.driver.vehicle_type": "vehicle_type harus MOTOR atau MOBIL.",
    "srv.driver.vehicle_type_closed":
      "Pendaftaran kendaraan besar T-Delivere (Pickup, Van, Box, Engkel, CDD, Fuso) belum dibuka. Saat ini pendaftaran hanya untuk Motor dan Mobil.",
    "srv.driver.vehicle_category":
      "vehicle_category harus standard, comfort, atau xl.",
    "srv.driver.comfort_motor_only":
      "Kategori comfort hanya untuk motor besar (vehicle_type MOTOR).",
    "srv.driver.xl_car_only":
      "Kategori XL hanya untuk mobil (vehicle_type MOBIL).",
    "srv.driver.vehicle_required":
      "vehicle_brand dan vehicle_plate wajib diisi.",
    "srv.driver.phone_duplicate":
      "Nomor HP sudah terdaftar sebagai driver.",
    "srv.driver.phone_merchant_account":
      "Nomor HP ini sudah terdaftar sebagai akun merchant Tinulung, jadi tidak bisa dipakai mendaftar sebagai driver. Pakai nomor HP lain atau hubungi CS Tinulung.",
    "srv.driver.registered_note":
      "Pendaftaran diterima. Status PENDING — menunggu verifikasi admin dan dokumen.",
    "srv.driver.id_required": "Parameter id wajib diisi.",
    "srv.driver.forbidden_profile":
      "Hanya boleh melihat profil driver sendiri.",
    "srv.driver.not_found": "Driver tidak ditemukan.",
    "srv.driver.docs_forbidden_view":
      "Hanya driver itu sendiri atau admin yang boleh melihat dokumen ini.",
    "srv.driver.docs_forbidden_upload":
      "Hanya driver itu sendiri atau admin yang boleh mengunggah dokumen.",
    "srv.driver.docs_forbidden_download":
      "Hanya driver itu sendiri atau admin yang boleh mengunduh dokumen ini.",
    "srv.driver.doc_not_found": "Dokumen tidak ditemukan.",
    "srv.driver.doc_file_missing":
      "File dokumen tidak tersimpan di server.",
    "srv.driver.upload_form_invalid": "Form upload tidak terbaca.",
    "srv.driver.doc_type_invalid":
      "doc_type harus salah satu: {types}.",
    "srv.driver.file_required":
      "File dokumen wajib dilampirkan (JPG/PNG/WebP/PDF, maks 5 MB).",
    "srv.driver.file_invalid_name": "Nama file wajib diisi.",
    "srv.driver.file_invalid_type":
      "Jenis file tidak didukung. Pakai JPG, PNG, WebP, atau PDF.",
    "srv.driver.file_empty": "File kosong / tidak terbaca.",
    "srv.driver.file_too_big": "File terlalu besar (maks 5 MB).",
    "srv.driver.file_url_required":
      "file_url wajib diisi (URL file yang sudah diunggah).",
    "srv.driver.expires_invalid":
      "Tanggal kedaluwarsa tidak valid — isi tanggal yang benar.",
    "srv.driver.expires_required":
      "Masa berlaku SIM/STNK wajib diisi — masukkan tanggal kedaluwarsanya.",
    "srv.driver.expires_past":
      "Masa berlaku sudah lewat — dokumen yang kedaluwarsa tidak bisa dipakai, unggah dokumen yang masih berlaku.",
    "srv.driver.doc_file_upload_required":
      "Unggah file dokumennya langsung — tautan file eksternal tidak lagi diterima.",
    "srv.driver.old_phone_proof_required":
      "Buktikan nomor lama dulu: masukkan kode verifikasi yang dikirim ke nomor HP lama, atau kata sandi akun.",
    "srv.driver.doc_saved_note":
      "Dokumen tersimpan di server dengan status PENDING, menunggu persetujuan admin.",
    "srv.driver.doc_received_note":
      "Dokumen diterima dengan status PENDING, menunggu persetujuan admin. (Tautan eksternal — unggah file langsung lebih disarankan.)",
    "srv.driver.location_forbidden_update":
      "Hanya driver itu sendiri atau admin yang boleh memperbarui lokasi.",
    "srv.driver.location_forbidden_view":
      "Hanya driver itu sendiri atau admin yang boleh melihat lokasi.",
    "srv.driver.location_invalid": "lat/lng wajib angka koordinat valid.",
    "srv.driver.payout_note":
      "Tarik saldomu lewat bagian Tarik saldo di bawah — minimal Rp25.000, satu permintaan aktif dalam satu waktu, diproses admin (transfer bank manual).",
    "srv.driver.payout_amount_invalid":
      "Jumlah penarikan minimal Rp25.000 dan tidak boleh melebihi saldomu.",
    "srv.driver.payout_bank_required":
      "Nama bank, nomor rekening, dan nama pemilik rekening wajib diisi.",
    "srv.driver.payout_insufficient":
      "Saldo tidak mencukupi untuk jumlah penarikan ini.",
    "srv.driver.payout_has_active":
      "Kamu masih punya satu permintaan penarikan yang menunggu diproses — tunggu sampai selesai dulu.",
    "srv.driver.payout_bank_unsupported":
      "Bank tujuan harus dipilih dari daftar bank yang tersedia.",
    "srv.driver.payout_account_invalid":
      "Nomor rekening harus digit angka dengan panjang yang wajar untuk bank itu — periksa lagi nomornya.",
    "srv.driver.payout_holder_invalid":
      "Nama pemilik rekening wajib diisi sesuai nama di rekening (tanpa angka).",
    "srv.driver.payout_not_eligible":
      "Akun drivermu masih menunggu persetujuan — penarikan bisa diajukan setelah akunmu disetujui.",
    "srv.driver.payout_not_found": "Permintaan penarikan tidak ditemukan.",
    "srv.driver.payout_not_cancellable":
      "Permintaan penarikan ini sudah tidak bisa dibatalkan karena statusnya bukan lagi menunggu diproses.",
    "srv.driver.topup_not_approved":
      "Top up hanya untuk driver yang sudah disetujui. Akunmu belum bisa top up saat ini.",
    // ---- Saldo driver dua kantong (11 Des 2026) ----
    "srv.driver.insufficient_balance":
      "Saldo dompet + bonusmu belum cukup untuk mengambil order ini. Top up dompet dulu, lalu coba lagi.",
    "srv.driver.amount_format_invalid":
      "Nominal harus angka bulat rupiah, contoh 25000 atau 25.000. Jangan pakai tanda minus, koma/desimal, huruf, atau simbol.",
    "srv.driver.topup_amount_invalid":
      "Jumlah top up dompet minimal Rp10.000 dan maksimal Rp10.000.000.",
    "srv.driver.topup_key_required":
      "Kunci idempotensi top up wajib dikirim. Coba lagi dari aplikasi.",
    "srv.driver.topup_insufficient":
      "Saldo akunmu tidak cukup untuk top up dompet sebesar itu.",
    "srv.driver.topup_conflict":
      "Top up dengan kunci yang sama sudah pernah tercatat dengan jumlah berbeda.",
    "srv.driver.topup_user_missing":
      "Akun driver ini belum terhubung ke akun Saldo. Hubungi admin Tinulung.",
    // ---- Edit Profil driver: email / nomor HP / kata sandi (11 Des 2026) ----
    "srv.driver.email_unchanged": "Email itu sudah terdaftar di akun ini.",
    "srv.driver.email_taken": "Email itu sudah dipakai akun lain.",
    "srv.driver.no_phone":
      "Akun ini belum punya nomor HP terdaftar untuk menerima kode verifikasi.",
    "srv.driver.email_otp_unavailable":
      "Verifikasi ganti email belum tersedia — coba lagi nanti.",
    "srv.driver.password_too_short": "Kata sandi baru minimal 8 karakter.",
    "srv.driver.password_too_long":
      "Kata sandi baru terlalu panjang (maks 128 karakter).",
    "srv.driver.password_mismatch": "Konfirmasi kata sandi tidak cocok.",
    "srv.driver.password_same_as_old":
      "Kata sandi baru tidak boleh sama dengan kata sandi lama.",
    "srv.driver.password_saved": "Kata sandi tersimpan.",
    "srv.driver.password_not_set_exists":
      "Kata sandi belum diatur karena nomor ini sudah terdaftar — atur kata sandi setelah masuk dengan OTP.",
    "srv.driver.verification_required":
      "Verifikasi dulu dengan kata sandi lama atau kode OTP yang dikirim ke nomor HP kamu.",
    "srv.driver.wrong_current_password": "Kata sandi lama salah.",
    "srv.driver.edit_not_allowed":
      "Edit profil hanya bisa mengubah email dan nomor telepon.",
    // ---- Verifikasi OTP pendaftaran (11 Des 2026, migrasi 023) ----
    "srv.driver.phone_not_verified":
      "Verifikasi nomor HP dulu dengan kode OTP sebelum mendaftar.",
    "srv.driver.phone_verified": "Nomor HP terverifikasi.",
    "srv.driver.registration_otp_unavailable":
      "Verifikasi pendaftaran belum tersedia — coba lagi nanti.",
    // ---- Verifikasi email sungguhan (11 Des 2026, migrasi 024) ----
    "srv.email.no_email": "Akun ini belum punya alamat email.",
    "srv.email.already_verified": "Email ini sudah terverifikasi.",
    "srv.email.not_configured":
      "Pengiriman email belum diatur — hubungi admin Tinulung.",
    "srv.email.send_failed":
      "Gagal mengirim kode verifikasi. Coba lagi sebentar lagi.",
    "srv.email.invalid_body": "Kode 6 digit wajib diisi.",
    "srv.email.no_active_code": "Belum ada kode aktif. Minta kode baru.",
    "srv.email.wrong_code": "Kode salah. Periksa lagi kode yang kamu terima.",
    "srv.email.too_many_requests":
      "Terlalu banyak permintaan kode. Coba lagi 1 jam lagi.",
    "srv.email.too_many_attempts":
      "Terlalu banyak percobaan salah. Minta kode baru 1 jam lagi.",
    "srv.email.cooldown": "Tunggu {wait} detik sebelum minta kode baru.",
    "srv.email.code_sent":
      "Kode verifikasi dikirim ke alamat email kamu.",
    "srv.email.verified": "Email terverifikasi.",
    // ---- Admin ----
    "srv.admin.drivers_status_invalid": "status tidak valid.",
    "srv.admin.driver_suspended":
      "Driver SUSPENDED — buka penangguhan dulu lewat aksi admin (bukan approve).",
    "srv.admin.docs_missing":
      "Dokumen wajib belum disetujui: {missing}. Setujui per dokumen dulu lewat review dokumen.",
    "srv.admin.approve_deprecated_note":
      "Endpoint per-driver ini deprecated — pakai review per-dokumen.",
    "srv.admin.doc_review_status":
      "status harus APPROVED, REJECTED, atau EXPIRED.",
    "srv.admin.doc_review_reason":
      "Alasan penolakan wajib diisi (min. 3 karakter) supaya driver tahu apa yang harus diperbaiki.",
    "srv.admin.doc_not_found": "Dokumen tidak ditemukan untuk driver ini.",
    "srv.admin.doc_review_approved":
      "Semua dokumen wajib disetujui — driver kini APPROVED dan bisa menerima order.",
    "srv.admin.doc_review_rejected":
      "Ada dokumen wajib ditolak — status driver menjadi REJECTED sampai driver mengunggah ulang dokumen itu.",
    "srv.admin.doc_review_pending":
      "Status driver menjadi PENDING (masih ada dokumen wajib yang belum disetujui).",
    "srv.admin.topup_driver_required": "driver_id wajib diisi.",
    "srv.admin.topup_amount_invalid":
      "Jumlah top-up harus Rp1.000–Rp10.000.000.",
    "srv.admin.topup_driver_not_found": "Driver tidak ditemukan.",
    "srv.admin.topup_driver_not_approved":
      "Top-up hanya untuk driver yang sudah APPROVED.",
    "srv.admin.topup_duplicate":
      "Top-up ini sudah tercatat — coba lagi bila saldo belum berubah.",
    "srv.admin.balance_kind_invalid":
      "kind harus topup atau deduction.",
    "srv.admin.deduction_reason":
      "Alasan pengurangan wajib diisi (min. 3 karakter) supaya driver tahu kenapa saldonya dikurangi.",
    "srv.admin.deduction_insufficient":
      "Saldo driver tidak mencukupi untuk pengurangan ini.",
    "srv.admin.payouts_status_invalid":
      "status harus REQUESTED, PAID, REJECTED, atau ALL.",
    "srv.admin.payout_action_invalid":
      "action harus PAID atau REJECTED.",
    "srv.admin.payout_reject_reason":
      "Alasan penolakan wajib diisi (min. 3 karakter) supaya driver tahu kenapa ditolak.",
    "srv.admin.payout_not_found": "Permintaan penarikan tidak ditemukan.",
    "srv.admin.payout_not_requested":
      "Permintaan penarikan ini sudah diproses sebelumnya.",
    "srv.admin.payout_insufficient":
      "Saldo driver tidak mencukupi jumlah penarikan ini.",
    "srv.admin.payout_duplicate":
      "Penarikan ini sudah ditandai dibayar sebelumnya.",
    // ---- Penarikan saldo pelanggan, sisi admin (11 Des 2026) ----
    "srv.admin.customer_payouts_status_invalid":
      "status harus PENDING, PAID, REJECTED, atau ALL.",
    "srv.admin.customer_payout_action_invalid":
      "action harus PAID atau REJECTED.",
    "srv.admin.customer_payout_reject_reason":
      "Alasan penolakan wajib diisi (min. 3 karakter) supaya pelanggan tahu kenapa ditolak.",
    "srv.admin.customer_payout_not_found":
      "Permintaan penarikan pelanggan tidak ditemukan.",
    "srv.admin.customer_payout_not_pending":
      "Permintaan penarikan pelanggan ini sudah diproses sebelumnya.",
    "srv.admin.customer_payout_insufficient":
      "Saldo pelanggan tidak mencukupi jumlah penarikan ini — status tidak diubah.",
    "srv.admin.customer_payout_duplicate":
      "Penarikan pelanggan ini sudah ditandai dibayar sebelumnya.",
    "srv.admin.report_date_invalid":
      "Tanggal harus format YYYY-MM-DD dan tanggal awal tidak boleh lewat tanggal akhir.",
    "srv.admin.report_range_too_long":
      "Rentang laporan maksimal 90 hari.",
    "srv.admin.sos_status_invalid":
      "status harus OPEN, RESOLVED, atau ALL.",
    "srv.admin.sos_not_found": "SOS tidak ditemukan.",
    "srv.admin.sos_already_resolved": "SOS sudah resolved.",
    "srv.admin.orders_status_invalid":
      "status harus salah satu: {statuses}.",
    "srv.admin.tariff_service_invalid":
      "service_key tidak dikenal. Pilihan: {choices}.",
    "srv.admin.tariff_invalid":
      "base_fare, per_km_rate, minimum_fare, tier_threshold_km, dan per_km_rate_after_tier harus angka >= 0.",
    // ---- T-Food (merchant + menu) ----
    "srv.food.merchant_name_required": "Nama merchant wajib diisi.",
    "srv.food.merchant_name_too_long": "Nama merchant maks. 120 karakter.",
    "srv.food.merchant_not_found": "Merchant tidak ditemukan.",
    "srv.food.menu_name_required": "Nama menu wajib diisi.",
    "srv.food.menu_price_invalid": "Harga menu harus angka >= 0.",
    "srv.food.menu_not_found": "Menu tidak ditemukan.",
    "srv.food.merchant_required": "merchant_id wajib diisi.",
    "srv.food.order_merchant_required":
      "Pilih merchant T-Food dulu.",
    "srv.food.order_merchant_inactive":
      "Merchant T-Food sudah tidak aktif.",
    "srv.food.order_items_required":
      "Pilih minimal satu menu T-Food.",
    "srv.food.order_item_invalid":
      "Ada menu T-Food yang tidak dikenal / sudah tidak aktif.",
    "srv.food.order_items_too_many":
      "Terlalu banyak menu berbeda dalam satu pesanan (maks. {max} menu). Kurangi item, lalu coba lagi.",
    "srv.food.order_qty_too_large":
      "Jumlah pesanan terlalu besar (maks. {maxPerItem} per menu, total {maxTotal} item). Kurangi jumlah, lalu coba lagi.",
    "srv.food.order_stops_not_allowed":
      "Order T-Food tidak bisa memakai pemberhentian tambahan — makanan diantar langsung dari warung ke alamat tujuan.",
    "srv.food.order_price_mismatch":
      "Harga menu T-Food berubah — ulangi pemesanan.",
    "srv.food.merchant_closed":
      "Warung sedang tutup. Coba lagi saat warung buka.",
    "srv.food.menu_unavailable":
      "Ada menu yang habis. Periksa lagi pesanan kamu.",
    "srv.food.menu_name_too_long": "Nama menu maks. 120 karakter.",
    "srv.food.menu_deskripsi_too_long":
      "Deskripsi menu maks. 1.000 karakter.",
    "srv.food.menu_tersedia_invalid":
      "tersedia/aktif menu harus true atau false.",
    "srv.food.menu_urutan_invalid":
      "Urutan menu harus angka bulat 0–9999.",
    "srv.food.menu_photo_invalid": "Foto menu harus JPG, PNG, atau WebP.",
    "srv.food.menu_photo_too_big": "Foto menu terlalu besar (maks 5 MB).",
    "srv.food.menu_photo_not_found": "Foto menu tidak ditemukan.",
    "srv.food.menu_photo_forbidden":
      "Foto menu ini hanya bisa dilihat pemilik atau admin.",
    // ---- T Merchant (akun + portal merchant, Batch A) ----
    "srv.merchant.owner_name_required": "Nama pemilik wajib diisi.",
    "srv.merchant.phone_invalid":
      "Nomor HP tidak valid (contoh: 812xxxx atau +62812xxxx).",
    "srv.merchant.email_invalid": "Email tidak valid.",
    "srv.merchant.password_too_short": "Kata sandi minimal 8 karakter.",
    "srv.merchant.password_too_long": "Kata sandi terlalu panjang (maks. 128 karakter).",
    "srv.merchant.password_mismatch": "Konfirmasi kata sandi tidak sama.",
    "srv.merchant.name_required": "Nama warung wajib diisi.",
    "srv.merchant.name_too_long": "Nama warung maks. 120 karakter.",
    "srv.merchant.address_required": "Alamat warung wajib diisi.",
    "srv.merchant.telepon_invalid": "Nomor telepon warung tidak valid.",
    "srv.merchant.location_invalid":
      "Titik lokasi tidak valid. Isi latitude dan longitude yang benar, atau kosongkan keduanya.",
    "srv.merchant.bank_required": "Nama bank wajib diisi.",
    "srv.merchant.account_holder_mismatch_ktp": "Nama pemilik rekening pencairan harus sama dengan nama pada KTP. Pendaftaran ditolak bila tidak sama — periksa kembali nama pemilik dan nama rekeningnya.",
    "srv.merchant.account_number_invalid":
      "Nomor rekening harus 5–30 digit angka.",
    "srv.merchant.account_holder_required": "Nama pemilik rekening wajib diisi.",
    "srv.merchant.phone_not_verified":
      "Nomor HP belum terverifikasi. Minta kode OTP dan verifikasi dulu sebelum mendaftar.",
    "srv.merchant.phone_or_email_taken":
      "Nomor HP atau email sudah terdaftar. Masuk saja, atau pakai nomor/email lain.",
    "srv.merchant.photo_invalid": "Foto warung harus JPG, PNG, atau WebP.",
    "srv.merchant.photo_too_big": "Foto warung terlalu besar (maks 5 MB).",
    "srv.merchant.photo_not_found": "Foto warung tidak ditemukan.",
    "srv.merchant.photo_forbidden":
      "Foto warung ini hanya bisa dilihat pemilik atau admin.",
    "srv.merchant.registered":
      "Pendaftaran merchant diterima. Menunggu verifikasi admin — kami kabari setelah disetujui.",
    "srv.merchant.signin_failed":
      "Masuk gagal. Periksa nomor HP dan kode/kata sandi kamu, atau daftar dulu sebagai merchant.",
    "srv.merchant.not_linked":
      "Akun ini belum punya warung terdaftar. Daftar dulu sebagai merchant.",
    "srv.merchant.use_portal":
      "Akun ini akun merchant. Masuk lewat portal merchant di merchant.tinulung.web.id — minta kode baru di sana.",
    "srv.merchant.not_found": "Merchant tidak ditemukan.",
    "srv.merchant.status_invalid":
      "Status merchant harus PENDING, APPROVED, REJECTED, atau SUSPENDED.",
    "srv.merchant.rejection_reason_required":
      "Alasan penolakan wajib diisi.",
    "srv.merchant.commission_invalid":
      "Komisi harus angka 0–100 (persen).",
    "srv.merchant.admin_not_found": "Merchant tidak ditemukan.",
    "srv.merchant.admin_status_invalid":
      "Status merchant harus PENDING, APPROVED, REJECTED, atau SUSPENDED.",
    "srv.merchant.admin_review_status_invalid":
      "Keputusan verifikasi harus APPROVED, REJECTED, atau SUSPENDED.",
    "srv.merchant.admin_review_reason_required":
      "Alasan penolakan wajib diisi.",
    "srv.merchant.suspended_locked":
      "Warung sedang dinonaktifkan admin — perubahan tidak bisa disimpan. Hubungi admin Tinulung.",
    "srv.merchant.rejected_locked":
      "Pendaftaran warung ditolak admin — data hanya bisa dilihat, tidak bisa diubah. Hubungi admin Tinulung.",
    "srv.merchant.bank_step_up_required":
      "Masukkan kata sandi pemilik saat ini untuk mengubah rekening pencairan.",
    "srv.merchant.bank_step_up_failed":
      "Kata sandi pemilik tidak cocok — rekening tidak diubah.",
    "srv.merchant.bank_snapshot_notice":
      "Rekening diubah. Pencairan yang sudah antre tetap ditransfer ke rekening lama (snapshot); rekening baru berlaku untuk pencairan berikutnya.",
    "srv.merchant.delete_blocked":
      "Merchant tidak bisa dihapus: masih ada saldo belum nol, pencairan antre/riwayat pencairan, atau order aktif. Selesaikan dulu semuanya.",
    "srv.merchant.admin_review_transition_invalid":
      "Transisi status merchant {from} ke {to} tidak sah.",
    "srv.merchant.staff_invite_pending":
      "Undangan staf terkirim sebagai pending. Staf baru aktif setelah pemilik nomor menerima undangan lewat kode OTP WhatsApp di halaman masuk merchant.",
    "srv.merchant.staff_invite_limit":
      "Batas undangan staf tercapai (maks. 20 pending dan 20 undangan per 24 jam per warung). Coba lagi nanti atau cabut undangan pending.",
    "srv.merchant.staff_invite_name_required":
      "Isi namamu untuk menerima undangan staf.",
    "srv.merchant.staff_invite_accepted":
      "Undangan staf diterima. Selamat datang di portal merchant.",
    "srv.merchant.jam_operasional_invalid":
      "Jam operasional tidak valid. Isi per hari (1=Senin..7=Minggu) dengan jam buka/tutup format HH:MM, atau kosongkan hari libur.",
    "srv.merchant.tutup_sementara_invalid":
      "Waktu tutup sementara tidak valid — harus waktu yang akan datang.",
    "srv.merchant.is_open_invalid": "is_open harus true atau false.",
    "srv.merchant.no_changes": "Tidak ada perubahan yang dikirim.",
    // ---- Cabang + peran staf (Batch F Fase 1) ----
    "srv.merchant.role_forbidden":
      "Peranmu di warung ini tidak punya akses untuk itu. Hubungi pemilik warung bila perlu akses tambahan.",
    "srv.merchant.branch_parent_not_approved":
      "Cabang hanya bisa ditambah dari warung yang sudah disetujui admin.",
    "srv.merchant.branch_created":
      "Cabang terkirim dan menunggu verifikasi admin sebelum tampil ke pelanggan.",
    "srv.merchant.staff_role_invalid":
      "Peran staf harus MANAGER atau STAFF.",
    "srv.merchant.staff_name_required":
      "Nama staf wajib diisi untuk nomor yang belum punya akun.",
    "srv.merchant.staff_phone_taken_role":
      "Nomor ini sudah terdaftar sebagai pelanggan/driver, jadi tidak bisa jadi staf warung. Pakai nomor lain yang belum terdaftar atau sudah akun merchant.",
    "srv.merchant.staff_is_owner":
      "Nomor ini adalah pemilik warung, jadi sudah punya akses penuh.",
    "srv.merchant.staff_not_found": "Staf tidak ditemukan.",
    "srv.merchant.staff_invited":
      "Staf ditambahkan. Ia masuk portal merchant dengan kode OTP WhatsApp ke nomornya.",
    "srv.merchant.staff_role_changed":
      "Nomor ini sudah staf outlet ini — perannya diubah sesuai undangan terbaru.",
    "srv.merchant.staff_already":
      "Nomor ini sudah staf outlet ini dengan peran yang sama — tidak ada perubahan.",
    // ---- Promo mandiri merchant (Batch F Fase 2) ----
    "srv.merchant.promo_not_found": "Promo tidak ditemukan.",
    "srv.merchant.promo_name_required": "Nama promo wajib diisi.",
    "srv.merchant.promo_name_too_long": "Nama promo maks. 120 karakter.",
    "srv.merchant.promo_percent_invalid":
      "Persen diskon harus bilangan bulat 1-90.",
    "srv.merchant.promo_min_invalid":
      "Minimal belanja harus bilangan bulat Rp0-Rp100.000.000.",
    "srv.merchant.promo_max_invalid":
      "Maksimal diskon harus bilangan bulat di atas Rp0 (atau kosongkan untuk tanpa batas).",
    "srv.merchant.promo_period_invalid":
      "Periode promo tidak valid. Waktu selesai harus sesudah waktu mulai.",
    "srv.merchant.promo_period_too_long":
      "Periode promo maks. 1 tahun.",
    "srv.merchant.promo_quota_invalid":
      "Kuota harus bilangan bulat di atas 0 (atau kosongkan untuk tanpa kuota).",
    "srv.merchant.promo_quota_below_used":
      "Kuota baru tidak boleh di bawah kuota yang sudah terpakai.",
    "srv.merchant.promo_active_invalid": "aktif harus true atau false.",
    // ---- Ulasan warung + laporan (Batch F Fase 3) ----
    "srv.merchant.review_stars_invalid": "Bintang harus bilangan bulat 1–5.",
    "srv.merchant.review_comment_too_long": "Komentar ulasan maks. 1000 karakter.",
    "srv.merchant.review_only_owner": "Hanya pemilik order yang boleh mengulas warung.",
    "srv.merchant.review_only_completed": "Ulasan warung hanya untuk order yang sudah selesai.",
    "srv.merchant.review_not_food": "Order ini bukan order T-Food, jadi tidak ada warung yang diulas.",
    "srv.merchant.review_duplicate": "Warung untuk order ini sudah kamu ulas. Ulasan tidak bisa diubah.",
    "srv.merchant.review_not_found": "Ulasan tidak ditemukan.",
    "srv.merchant.review_reply_required": "Balasan warung wajib diisi.",
    "srv.merchant.review_reply_too_long": "Balasan warung maks. 1000 karakter.",
    "srv.merchant.review_reply_duplicate": "Ulasan ini sudah dibalas. Balasan hanya bisa satu kali dan tidak bisa diubah.",
    "srv.merchant.review_hidden": "Ulasan ini disembunyikan admin dan tidak bisa dibalas.",
    "srv.merchant.review_no_reply": "Ulasan ini belum punya balasan warung.",
    "srv.merchant.review_moderation_invalid": "target harus review atau reply, dan action harus hide atau show.",
    "srv.merchant.review_moderation_reason_required": "Alasan menyembunyikan wajib diisi.",
    "srv.merchant.review_moderation_reason_too_long": "Alasan moderasi maks. 500 karakter.",
    "srv.merchant.review_table_missing": "Ulasan warung belum tersedia. Coba lagi nanti.",
    "srv.merchant.report_range_invalid": "Rentang laporan harus today, 7d, atau 30d.",
    "srv.food.merchant_promo_unavailable":
      "Promo warung itu sudah tidak berlaku atau diskonnya berubah. Periksa lagi totalnya, lalu pesan ulang.",
    // ---- Order masuk merchant (Batch C) ----
    "srv.merchant.order_action_invalid":
      "action harus accept, preparing, ready, atau reject.",
    "srv.merchant.order_not_found": "Order tidak ditemukan.",
    "srv.merchant.order_transition_invalid":
      "Order berstatus merchant {status} tidak bisa melakukan aksi ini.",
    "srv.merchant.order_window_not_open":
      "Order terjadwal ini belum bisa direspons — jendela respons dibuka 30 menit sebelum jadwalnya.",
    "srv.merchant.order_expired":
      "Waktu respons order ini sudah habis — order dibatalkan otomatis.",
    "srv.merchant.order_not_active":
      "Order ini sudah tidak aktif (status {status}).",
    "srv.merchant.prep_minutes_invalid":
      "prep_minutes wajib bilangan bulat 5–120 (perkiraan waktu masak).",
    "srv.merchant.reject_reason_invalid":
      "Alasan penolakan wajib salah satu: MENU_HABIS, WARUNG_TUTUP, TERLALU_RAMAI, LAINNYA.",
    "srv.dispatch.merchant_not_ready":
      "Warung belum menyiapkan pesanan — driver dicarikan setelah pesanan siap.",
    "srv.dispatch.merchant_timeout":
      "Warung tidak merespons tepat waktu — order dibatalkan.",
    "srv.food.note_too_long": "Catatan untuk warung maks. 200 karakter.",
    // ---- Dompet / Saldo ----
    "srv.wallet.forbidden_view": "Hanya boleh melihat saldo sendiri.",
    "srv.wallet.topup_forbidden": "Top-up hanya untuk akun sendiri.",
    "srv.wallet.topup_amount": "amount harus Rp{min}–Rp{max}.",
    "srv.wallet.topup_key_required":
      "idempotency_key wajib diisi (dari klien, unik per percobaan top-up).",
    "srv.wallet.gateway_invalid": "gateway harus 'duitku' atau 'dana'.",
    "srv.wallet.topup_duplicate":
      "Top-up ini sudah pernah dicatat (idempotency_key sama). Saldo belum bertambah; pembayaran belum diproses.",
    "srv.wallet.topup_pending":
      "Top-up dicatat sebagai PENDING_GATEWAY. Gateway pembayaran produksi belum terhubung, jadi saldo belum bertambah dan pembayaran belum diproses. Jangan klaim top-up berhasil sampai gateway live.",
    "srv.wallet.gateway_not_configured":
      "Gateway {gateway} belum terkonfigurasi (kredensial env belum diisi). Top-up hanya tercatat sebagai niat; saldo belum bertambah dan tidak ada halaman bayar.",
    "srv.wallet.topup_table_missing":
      "Tabel top-up gateway belum dibuat (migrasi 005 belum dijalankan). Top-up hanya tercatat sebagai niat; saldo belum bertambah.",
    "srv.wallet.invoice_created":
      "Invoice gateway dibuat. Saldo baru bertambah setelah pembayaran di gateway selesai dan callback terverifikasi diterima.",
    "srv.wallet.gateway_invoice_failed":
      "Gateway {gateway} gagal membuat halaman pembayaran. Coba lagi sebentar lagi.",
    "srv.wallet.pay_only_owner": "Hanya pemilik order yang boleh membayar.",
    "srv.wallet.pay_wrong_status":
      "Order {status} belum bisa dibayar Saldo (bayar setelah COMPLETED).",
    "srv.wallet.pay_no_driver":
      "Order tanpa driver tidak bisa dibayar Saldo.",
    "srv.wallet.pay_invalid_fare": "Total fare tidak valid.",
    "srv.wallet.pay_insufficient":
      "Saldo tidak cukup (saldo Rp{balance}, butuh Rp{total}).",
    "srv.wallet.tx_forbidden":
      "Hanya boleh melihat mutasi dompet sendiri.",
    "srv.wallet.tx_ref_type": "ref_type harus salah satu: {types}.",
    // ---- Penarikan saldo pelanggan (11 Des 2026) ----
    "srv.wallet.payout_amount_invalid":
      "Jumlah penarikan minimal Rp25.000 dan tidak boleh melebihi saldomu.",
    "srv.wallet.payout_bank_required":
      "Nama bank, nomor rekening, dan nama pemilik rekening wajib diisi.",
    "srv.wallet.payout_insufficient":
      "Saldo tidak mencukupi untuk jumlah penarikan ini.",
    "srv.wallet.payout_has_active":
      "Kamu masih punya satu permintaan penarikan yang menunggu diproses — tunggu sampai selesai dulu.",
    // ---- Poin ----
    "srv.points.forbidden": "Hanya boleh melihat poin sendiri.",
    "srv.points.unavailable": "Sistem poin belum tersedia.",
    "srv.points.redeem_invalid":
      "Jumlah poin minimal 100 dan kelipatan 100.",
    "srv.points.redeem_key_required":
      "idempotency_key wajib diisi (dari klien, unik per percobaan penukaran).",
    "srv.points.insufficient": "Poin tidak cukup untuk penukaran ini.",
    // ---- Alamat tersimpan ----
    "srv.place.type_invalid":
      "Jenis alamat hanya boleh PERSONAL atau BUSINESS.",
    "srv.place.name_required": "Nama alamat wajib diisi.",
    "srv.place.name_too_long": "Nama alamat maksimal {max} karakter.",
    "srv.place.address_required": "Alamat wajib diisi.",
    "srv.place.lat_invalid": "Latitude harus angka antara -90 dan 90.",
    "srv.place.lng_invalid": "Longitude harus angka antara -180 dan 180.",
    "srv.place.latlng_pair":
      "Latitude dan longitude harus diisi berpasangan.",
    "srv.place.category_too_long": "Kategori maksimal {max} karakter.",
    "srv.place.unavailable": "Alamat tersimpan belum tersedia.",
    "srv.place.not_found": "Alamat tidak ditemukan.",
    "srv.place.no_changes": "Tidak ada field yang diubah.",
    // ---- Voucher ----
    "srv.promo.service_unknown":
      "service_key tidak dikenal atau belum punya tarif (T-Food masih Segera).",
    "srv.promo.distance_invalid": "distance_km wajib angka > 0.",
    "srv.promo.unknown": "Voucher tidak dikenal.",
    "srv.promo.not_available": "Voucher belum tersedia.",
    "srv.promo.not_eligible":
      "Voucher {title} tidak berlaku untuk order ini.",
    "srv.promo.min_order":
      "Voucher {title} hanya berlaku bila total tarif minimal Rp{min}.",
    // ---- Rating ----
    "srv.rating.stars_invalid": "stars harus bilangan bulat 1–5.",
    "srv.rating.tip_invalid": "tip harus angka >= 0.",
    "srv.rating.tip_gateway_not_configured":
      "Pembayaran QRIS belum tersedia (gateway Duitku belum terkonfigurasi). Tip belum dicatat — silakan pilih Saldo atau coba lagi nanti.",
    "srv.rating.tip_gateway_invoice_failed":
      "Gagal membuat halaman pembayaran QRIS. Tip belum dicatat — coba lagi sebentar lagi.",
    "srv.rating.tip_table_missing":
      "Tabel pembayaran tip belum dibuat (migrasi 025 belum dijalankan). Tip belum dicatat.",
    "srv.rating.tip_action_invalid": "Aksi tip tidak valid.",
    "srv.rating.tip_not_pending":
      "Tidak ada tip QRIS yang menunggu pembayaran untuk order ini.",
    "srv.rating.tip_retry_gateway_not_configured":
      "Pembayaran QRIS belum tersedia (gateway Duitku belum terkonfigurasi). Tip kamu tetap tercatat — silakan bayar pakai Saldo atau coba lagi nanti.",
    "srv.rating.tip_retry_invoice_failed":
      "Gagal membuat halaman pembayaran QRIS baru. Tip kamu tetap tercatat — coba lagi sebentar lagi atau bayar pakai Saldo.",
    "srv.rating.only_completed": "Rating hanya untuk order COMPLETED.",
    "srv.rating.only_owner": "Hanya pemilik order yang boleh menilai.",
    "srv.rating.only_driver":
      "Hanya driver order itu yang boleh menilai.",
    "srv.rating.no_reviewee": "Tidak ada pihak lain untuk dinilai.",
    "srv.rating.self": "Tidak boleh menilai diri sendiri.",
    "srv.rating.duplicate":
      "Satu reviewer hanya boleh satu rating per order.",
    "srv.rating.params_required":
      "Parameter driver_id atau order_id wajib diisi.",
    "srv.rating.forbidden_view":
      "Tidak berhak melihat rating order ini.",
    // ---- Realtime ----
    "srv.realtime.not_configured":
      "Realtime belum dikonfigurasi (env Pusher belum diisi). Pakai polling berkala.",
    "srv.realtime.socket_invalid": "socket_id tidak valid.",
    "srv.realtime.channel_invalid": "channel_name tidak valid.",
    "srv.realtime.channel_forbidden":
      "Channel ini hanya untuk pelanggan & driver order tersebut.",
    // ---- SOS ----
    "srv.sos.user_id_mismatch": "user_id tidak sama dengan sesi login.",
    "srv.sos.user_role_mismatch": "user_role tidak sama dengan sesi login.",
    "srv.sos.order_not_found": "order_id tidak ditemukan.",
    "srv.sos.recorded_note":
      "SOS tercatat sebagai OPEN. Admin akan menindaklanjuti.",
    "srv.sos.forbidden_view": "Hanya boleh melihat SOS milik sendiri.",
    "srv.sos.throttled":
      "Terlalu banyak sinyal SOS dalam sejam terakhir — sinyal sebelumnya sudah tercatat dan ditindaklanjuti admin. Bila mendesak, hubungi nomor darurat.",
    // ---- Tarif publik ----
    "srv.tariff.note":
      "Total contoh untuk jarak 5 km. Total pasti dihitung saat order dibuat.",
    // ---- Quote tarif (POST/GET /fare-quote, Paket F) ----
    "srv.farequote.items_invalid":
      "items harus berisi 1–32 permintaan tarif.",
    "srv.farequote.item_invalid":
      "Setiap item harus berisi service dan km (angka 0–500).",
    "srv.farequote.rate_limited":
      "Terlalu banyak permintaan tarif — tunggu sebentar lalu coba lagi.",
    // ---- Umum (helper dbErrorResponse di tinulung-helpers.js) ----
    "srv.common.db_not_configured":
      "Layanan masuk sedang bermasalah, coba lagi sebentar lagi.",
    "srv.common.csrf_forbidden":
      "Permintaan ditolak karena berasal dari situs lain. Muat ulang halaman Tinulung lalu coba lagi.",
    "srv.common.db_busy": "Server sedang sibuk, coba lagi sebentar lagi.",
    "srv.common.internal": "Kesalahan server.",
  },
  en: {
    // ---- Auth: email / Google / logout / admin / refresh ----
    "srv.auth.mode_invalid": "mode must be 'masuk' or 'daftar'.",
    "srv.auth.account_blocked": "This account cannot be used. Please contact Tinulung support.",
    "srv.fake_order.reason_required": "Choose a reason for the fake-order report.",
    "srv.fake_order.reported": "Report received. That customer's account has been blocked.",
    "srv.fake_order.reported_ended":
      "Report received. That customer's account has been blocked and the order has been ended — you are free to take other orders.",
    "srv.fake_order.reported_review":
      "Report received and queued for admin review. The customer's account is temporarily restricted from placing orders.",
    "srv.fake_order.reported_ended_review":
      "Report received and queued for admin review. The order has been ended — you are free to take other orders.",
    "srv.fake_order.order_restricted":
      "Your account is temporarily restricted from placing orders until {until} while a report is reviewed. Contact Tinulung support if this is a mistake.",
    "srv.fake_order.review_reason_required": "A review reason is required.",
    "srv.fake_order.report_not_found": "Report not found.",
    "srv.driver_cancel.reason_required": "A reason for cancelling the order is required.",
    "srv.driver_cancel.too_late":
      "The trip is already under way, so the order cannot be cancelled. If this is a fake order, use the fake-order report.",
    "srv.driver_cancel.not_cancellable":
      "An order with status {status} cannot be cancelled by the driver.",
    "srv.driver_cancel.requeued":
      "The order was removed from you and is being offered to another driver.",
    "srv.driver_cancel.cancelled_fallback":
      "The order was cancelled. The customer's balance was refunded if they had paid with Balance.",
    "srv.fake_order.unavailable": "The fake-order report feature is not available yet.",
    "srv.fake_order.unblock_reason_required": "A reason for unblocking is required.",
    "srv.fake_order.blocklist_not_found": "Blocklist entry not found.",
    "srv.auth.name_required": "name is required when signing up.",
    "srv.auth.phone_invalid": "phone is not valid (e.g. 812xxxx).",
    "srv.auth.signup_welcome": "Account created. Welcome to Tinulung.",
    "srv.auth.signin_ok": "Signed in successfully.",
    "srv.auth.google_token_required": "Google id_token is required.",
    "srv.auth.google_token_invalid":
      "Google token is invalid or expired.",
    "srv.auth.google_link_failed":
      "Google account could not be linked.",
    "srv.auth.google_signin_ok": "Signed in with Google.",
    "srv.auth.google_email_mismatch":
      "Use the Google account with the same email as this account.",
    "srv.auth.google_already_linked":
      "This Google account is already linked to another account.",
    "srv.auth.google_link_unavailable":
      "Google linking is not available yet.",
    "srv.auth.signout_ok": "Signed out successfully.",
    "srv.auth.admin_not_configured":
      "Admin is not configured yet (env TINULUNG_ADMIN_PIN is not set).",
    "srv.auth.admin_pin_wrong": "Wrong admin PIN.",
    "srv.auth.admin_signin_ok": "Signed in as admin.",
    "srv.auth.refresh_invalid":
      "Refresh session is invalid or expired. Please sign in again.",
    "srv.auth.account_not_found": "Account not found.",
    "srv.auth.security_unavailable":
      "Account security service is not available yet.",
    "srv.auth.sessions_unavailable": "Sign-in history is not available yet.",
    "srv.auth.phone_otp_unavailable":
      "Phone verification is not available yet. Please try again later.",
    // Messages from tinulung-auth.js (loginByEmail + requireAuth guards).
    "srv.auth.invalid_email": "Invalid email.",
    "srv.auth.invalid_password": "Password must be at least 8 characters.",
    "srv.auth.email_taken": "This email is already registered. Please sign in.",
    "srv.auth.email_or_phone_taken":
      "This email or phone number is already registered.",
    "srv.auth.invalid_credentials": "Incorrect email or password.",
    "srv.auth.password_too_long": "Password must be at most 128 characters.",
    "srv.auth.too_many_login_attempts":
      "Too many failed sign-in attempts. Please try again in {minutes} minutes.",
    "srv.auth.google_link_conflict":
      "This email is already registered with another sign-in method. Sign in with your phone number or password, then link Google in Account Security.",
    "srv.auth.unauthorized":
      "Session not found or expired. Please sign in.",
    "srv.auth.forbidden":
      "This account role is not allowed on this endpoint.",
    "srv.auth.driver_not_linked":
      "This driver session is not linked to a driver profile. Please register as a driver first.",
    // ---- OTP ----
    "srv.otp.invalid_purpose": "Unknown OTP purpose.",
    "srv.otp.invalid_phone":
      "Phone number is not valid (e.g. 812xxxx or +62812xxxx).",
    "srv.otp.too_many_requests":
      "Too many code requests. Try again in 1 hour.",
    "srv.otp.cooldown":
      "Wait {wait} seconds before requesting a new code.",
    "srv.otp.not_configured":
      "OTP service is not available yet. Please try again later.",
    "srv.otp.send_failed":
      "Failed to send the OTP code. Please try again shortly.",
    "srv.otp.invalid_body":
      "Phone number and 6-digit code are required.",
    "srv.otp.no_active_code": "No active code. Request a new code.",
    "srv.otp.too_many_attempts":
      "Too many wrong attempts. Request a new code.",
    "srv.otp.wrong_code": "Wrong code. Check the code you received.",
    "srv.otp.sent_whatsapp":
      "OTP code sent via WhatsApp. Valid for 5 minutes.",
    "srv.otp.signin_driver": "Signed in as driver.",
    "srv.otp.signin_welcome": "Signed in successfully. Welcome to Tinulung.",
    // ---- Password reset ----
    "srv.reset.request_generic":
      "If an account with that email/phone number exists and has a registered phone number, a reset code was sent via WhatsApp. Valid for 5 minutes.",
    "srv.reset.code_ok": "Code correct. Enter your new password.",
    "srv.reset.password_changed":
      "Password changed. All other devices were signed out automatically — please sign in again with your new password.",
    "srv.reset.invalid_token": "Reset token is invalid or expired.",
    "srv.reset.password_too_short":
      "New password must be at least 8 characters.",
    "srv.reset.password_too_long":
      "New password is too long (max 128 characters).",
    "srv.reset.password_mismatch": "Password confirmation does not match.",
    "srv.reset.password_same_as_old":
      "New password must be different from the old password.",
    // ---- Profile ----
    "srv.profile.name_invalid":
      "Full name must be at least 2 characters (max 100).",
    "srv.profile.nothing_to_update": "No changes to save.",
    "srv.profile.account_not_found":
      "Account not found. Please sign in again.",
    "srv.profile.otp_required":
      "Enter the 6-digit verification code sent to your new phone number.",
    "srv.profile.phone_unchanged":
      "That phone number is already registered on this account.",
    "srv.profile.phone_taken":
      "That phone number is already used by another account.",
    // ---- Orders ----
    "srv.order.not_found": "Order not found.",
    "srv.order.forbidden_view":
      "You don't have permission to view this order.",
    "srv.order.forbidden_edit":
      "You don't have permission to change this order.",
    "srv.order.forbidden_cancel":
      "You don't have permission to cancel this order.",
    "srv.order.forbidden_own": "You can only view your own orders.",
    "srv.order.id_required": "order_id is required.",
    "srv.order.invalid_service":
      "service_type/variant is unknown or has no tariff yet (T-Food is coming soon).",
    "srv.order.service_coming_soon":
      "{service} is still Coming Soon and cannot be booked yet. T-Bike and T-Car are currently available.",
    "srv.order.invalid_payment":
      "payment_method must be one of: {methods}.",
    "srv.order.qris_unavailable":
      "QRIS payment for orders is not available yet. Choose Saldo Bakulanku or Cash.",
    "srv.order.active_limit":
      "You still have {max} active orders. Finish or cancel one of them before placing a new order.",
    "srv.order.rate_limited":
      "Too many orders placed in a short time. Wait a few minutes, then try again.",
    "srv.order.total_too_large":
      "The order total is too large to process. Reduce the item quantities or the estimated goods price, then try again.",
    "srv.order.invalid_location":
      "pickup_lat/lng and destination_lat/lng must be valid coordinates.",
    "srv.order.invalid_address":
      "pickup_address and destination_address are required.",
    "srv.order.invalid_stops":
      "stops must be an array (max 5), each stop with a valid address and coordinates.",
    "srv.order.invalid_distance":
      "distance_km must be a number greater than 0 (calculated by TomTom on the client).",
    "srv.order.goods_estimate_invalid":
      "goods_estimate must be a number >= 0.",
    "srv.order.duration_invalid":
      "duration_min must be a whole number of 1–10080 minutes.",
    "srv.order.goods_estimate_required":
      "Estimated goods price is required when paying with Saldo (held in advance together with the delivery fee).",
    "srv.order.goods_estimate_min":
      "Estimated goods price must be at least Rp{min} when paying with Saldo.",
    "srv.order.goods_price_required":
      "The driver hasn't entered the actual goods price yet — enter it before completing the order.",
    "srv.order.goods_price_invalid": "goods_actual must be a number >= 0.",
    "srv.order.goods_price_status":
      "The goods price can only be entered while the order is {statuses}.",
    "srv.order.goods_price_not_shopping":
      "Goods price is only for T-Mart/T-Shop orders.",
    "srv.order.weight_invalid":
      "package_weight_kg must be a number greater than 0.",
    "srv.order.dhemat_distance":
      "Delivery Hemat (Same Day) is only for distances up to 15 km. For longer distances, choose Delivery Motor.",
    "srv.order.distance_limit":
      "This service is only for distances up to {max} km — for driver and passenger safety.",
    "srv.order.dhemat_weight_required":
      "Package weight is required for Delivery Hemat (max 5 kg).",
    "srv.order.dhemat_weight_limit":
      "Delivery Hemat (Same Day) is only for packages up to 5 kg. For heavier packages, choose Delivery Motor.",
    "srv.order.store_name_required":
      "Store name is required (the store chosen by the customer).",
    "srv.order.shopping_list_required": "Shopping list is required.",
    "srv.order.guest_pair":
      "Passenger name and phone number must be filled in together (both, when ordering for someone else).",
    "srv.order.guest_phone":
      "Passenger phone number must be at least 9 digits.",
    "srv.order.scheduled_invalid":
      "scheduled_at must be a valid date (ISO 8601 format).",
    "srv.order.scheduled_past": "Pickup time must be in the future.",
    "srv.order.scheduled_too_far":
      "Pickup time can be at most 30 days ahead.",
    "srv.order.no_tariff": "This service has no tariff yet.",
    "srv.order.patch_body_invalid":
      "Body must contain to_status and version (number).",
    "srv.order.cannot_cancel_status":
      "Order with status {status} cannot be cancelled.",
    "srv.order.transition_invalid":
      "Transition {from} -> {to} is not allowed.",
    "srv.order.transition_forbidden_role":
      "Your role can't move this order to status {to}.",
    "srv.order.distance_unreasonable":
      "The trip distance doesn't make sense for this pickup and destination. Check the pickup/destination points, then try again.",
    "srv.order.idempotency_key_invalid":
      "idempotency_key must be a valid UUID.",
    "srv.order.version_conflict":
      "Order version has changed (try again with the latest version).",
    "srv.order.version_conflict_send":
      "Order version has changed (send the latest version {version}).",
    "srv.order.cannot_cancel": "This order cannot be cancelled.",
    "srv.order.cannot_cancel_merchant_accepted":
      "The outlet has already accepted your order and is preparing it, so it cannot be cancelled by yourself. Contact Tinulung CS for help.",
    "srv.order.changed_retry":
      "Order status has already changed (try again).",
    "srv.order.photo_pickup_required":
      "Pickup photo must be uploaded first before starting the trip ({service}).",
    "srv.order.photo_delivery_required":
      "Delivery photo must be uploaded first before completing the order ({service}).",
    "srv.order.photo_type_invalid":
      "Invalid photo type (use PICKUP or DELIVERY).",
    "srv.order.photo_not_required":
      "Proof photos are only for T-Delivere, T-Shop, T-Mart, and T-Food.",
    "srv.order.photo_wrong_status":
      "A {type} photo can only be uploaded while the order is {statuses}.",
    "srv.order.photo_driver_only":
      "Only the driver assigned to this order can upload photos.",
    "srv.order.photo_file_required": "A photo file is required.",
    "srv.order.refund_full":
      "Saldo payment was refunded in full to the customer's wallet.",
    "srv.order.refund_none_recorded":
      "No Saldo payment was recorded, so there is nothing to refund.",
    "srv.order.refund_none_cash": "No refund (Cash/QRIS payment).",
    "srv.order.activate_wrong_status":
      "Order has status {status}, not Scheduled — not activated.",
    "srv.order.activate_too_early":
      "Pickup time has not arrived yet — order not activated yet.",
    // ---- Order chat ----
    "srv.chat.only_parties":
      "Chat is only for this order's customer & driver.",
    "srv.chat.closed":
      "Chat is only active while the order is {statuses} (current status: {status}).",
    "srv.chat.message_required": "message is required.",
    "srv.chat.message_too_long":
      "message must be at most 2000 characters.",
    "srv.chat.empty_message": "A text message or an attachment is required.",
    "srv.chat.blocked_phone":
      "Message not sent — phone numbers can't be shared in chat.",
    "srv.chat.blocked_content":
      "Message not sent — this message violates Tinulung's Terms & Conditions.",
    "srv.chat.realtime_on":
      "Realtime is active (WebSocket via Pusher); polling is only a fallback.",
    "srv.chat.realtime_off":
      "Realtime is not configured yet — poll GET regularly (?since= for new messages).",
    // ---- Dispatch ----
    "srv.dispatch.only_owner":
      "Only the order owner may call dispatch.",
    "srv.dispatch.wrong_status":
      "Order is already {status}; no longer searching for a driver.",
    "srv.dispatch.no_driver":
      "No suitable driver near the pickup point yet. Order stays SEARCHING.",
    "srv.dispatch.action_invalid": 'action must be "ACCEPT" or "REJECT".',
    "srv.dispatch.offer_not_found": "Offer not found.",
    "srv.dispatch.offer_not_yours": "This offer is not for you.",
    "srv.dispatch.offer_closed": "Offer is already {status}.",
    "srv.dispatch.order_taken_status":
      "Order is already {status} (taken by another driver).",
    "srv.dispatch.order_taken":
      "Order has already been taken by another driver.",
    "srv.dispatch.no_more_candidates":
      "No other candidates. Order stays SEARCHING.",
    "srv.dispatch.driver_not_approved":
      "Your driver account is not approved yet, so you cannot accept this order.",
    "srv.dispatch.driver_offline":
      "You are OFFLINE. Go ONLINE first, then accept the order again.",
    "srv.dispatch.vehicle_mismatch":
      "Your vehicle does not match this order's service.",
    "srv.dispatch.docs_incomplete":
      "Your driver documents are incomplete or expired, so you cannot accept this order.",
    "srv.dispatch.driver_busy":
      "You still have an active trip. Finish that trip before accepting another order.",
    // ---- Push (order-offer notifications, 11 Dec 2026) ----
    "srv.push.not_configured":
      "Push notifications are not configured on the server (VAPID keys not set).",
    "srv.push.subscription_invalid":
      "Push subscription data is invalid (endpoint + p256dh/auth keys are required).",
    "srv.push.endpoint_required": "Push subscription endpoint is required.",
    // ---- Driver ----
    "srv.driver.use_portal":
      "This is a driver account. Sign in through the driver portal at driver.tinulung.web.id.",
    "srv.driver.name_required": "name is required.",
    "srv.driver.phone_invalid":
      "phone must be a valid Indonesian phone number (e.g. 812xxxx / +62812xxxx).",
    "srv.driver.email_invalid": "email is not valid.",
    "srv.driver.vehicle_type": "vehicle_type must be MOTOR or MOBIL.",
    "srv.driver.vehicle_type_closed":
      "Registration for large T-Delivere vehicles (Pickup, Van, Box, Engkel, CDD, Fuso) is not open yet. Registration is currently only for motorbikes and cars.",
    "srv.driver.vehicle_category":
      "vehicle_category must be standard, comfort, or xl.",
    "srv.driver.comfort_motor_only":
      "The comfort category is only for big bikes (vehicle_type MOTOR).",
    "srv.driver.xl_car_only":
      "The XL category is only for cars (vehicle_type MOBIL).",
    "srv.driver.vehicle_required":
      "vehicle_brand and vehicle_plate are required.",
    "srv.driver.phone_duplicate":
      "Phone number is already registered as a driver.",
    "srv.driver.phone_merchant_account":
      "This phone number is already registered as a Tinulung merchant account, so it cannot be used to register as a driver. Use a different phone number or contact Tinulung support.",
    "srv.driver.registered_note":
      "Registration received. Status is PENDING — waiting for admin verification and documents.",
    "srv.driver.id_required": "The id parameter is required.",
    "srv.driver.forbidden_profile":
      "You can only view your own driver profile.",
    "srv.driver.not_found": "Driver not found.",
    "srv.driver.docs_forbidden_view":
      "Only that driver or an admin may view these documents.",
    "srv.driver.docs_forbidden_upload":
      "Only that driver or an admin may upload documents.",
    "srv.driver.docs_forbidden_download":
      "Only that driver or an admin may download this document.",
    "srv.driver.doc_not_found": "Document not found.",
    "srv.driver.doc_file_missing":
      "Document file is not stored on the server.",
    "srv.driver.upload_form_invalid": "Upload form could not be read.",
    "srv.driver.doc_type_invalid": "doc_type must be one of: {types}.",
    "srv.driver.file_required":
      "Document file is required (JPG/PNG/WebP/PDF, max 5 MB).",
    "srv.driver.file_invalid_name": "File name is required.",
    "srv.driver.file_invalid_type":
      "File type is not supported. Use JPG, PNG, WebP, or PDF.",
    "srv.driver.file_empty": "File is empty / unreadable.",
    "srv.driver.file_too_big": "File is too large (max 5 MB).",
    "srv.driver.file_url_required":
      "file_url is required (URL of the already-uploaded file).",
    "srv.driver.expires_invalid": "The expiry date is not valid — enter a correct date.",
    "srv.driver.expires_required":
      "SIM/STNK expiry is required — enter the expiry date.",
    "srv.driver.expires_past":
      "That expiry date has passed — an expired document cannot be used, upload a valid one.",
    "srv.driver.doc_file_upload_required":
      "Upload the document file directly — external file links are no longer accepted.",
    "srv.driver.old_phone_proof_required":
      "Prove the old number first: enter the verification code sent to your old phone number, or your account password.",
    "srv.driver.doc_saved_note":
      "Document saved on the server with status PENDING, waiting for admin approval.",
    "srv.driver.doc_received_note":
      "Document received with status PENDING, waiting for admin approval. (External link — direct file upload is recommended.)",
    "srv.driver.location_forbidden_update":
      "Only that driver or an admin may update the location.",
    "srv.driver.location_forbidden_view":
      "Only that driver or an admin may view the location.",
    "srv.driver.location_invalid": "lat/lng must be valid coordinates.",
    "srv.driver.payout_note":
      "Withdraw your balance in the Withdraw balance section below — min Rp25,000, one active request at a time, processed by the admin (manual bank transfer).",
    "srv.driver.payout_amount_invalid":
      "Withdrawal amount must be at least Rp25,000 and no more than your balance.",
    "srv.driver.payout_bank_required":
      "Bank name, account number, and account holder name are required.",
    "srv.driver.payout_insufficient":
      "Your balance is not enough for this withdrawal amount.",
    "srv.driver.payout_has_active":
      "You still have one payout request waiting to be processed — wait until it is done first.",
    "srv.driver.payout_bank_unsupported":
      "The destination bank must be chosen from the available bank list.",
    "srv.driver.payout_account_invalid":
      "The account number must be digits of a reasonable length for that bank — please check it again.",
    "srv.driver.payout_holder_invalid":
      "The account holder name is required, as written on the account (no digits).",
    "srv.driver.payout_not_eligible":
      "Your driver account is still awaiting approval — you can request a payout once your account is approved.",
    "srv.driver.payout_not_found": "Payout request not found.",
    "srv.driver.payout_not_cancellable":
      "This payout request can no longer be cancelled because it is no longer awaiting processing.",
    "srv.driver.topup_not_approved":
      "Top-ups are only for approved drivers. Your account can't top up right now.",
    // ---- Driver balance, two pockets (11 Dec 2026) ----
    "srv.driver.insufficient_balance":
      "Your wallet + bonus balance is not enough to take this order. Top up your wallet first, then try again.",
    "srv.driver.amount_format_invalid":
      "The amount must be a whole rupiah number, for example 25000 or 25.000. Do not use a minus sign, commas/decimals, letters, or symbols.",
    "srv.driver.topup_amount_invalid":
      "Wallet top-up amount must be between Rp10,000 and Rp10,000,000.",
    "srv.driver.topup_key_required":
      "A top-up idempotency key is required. Please try again from the app.",
    "srv.driver.topup_insufficient":
      "Your account balance is not enough for that wallet top-up.",
    "srv.driver.topup_conflict":
      "A top-up with the same key was already recorded with a different amount.",
    "srv.driver.topup_user_missing":
      "This driver account is not linked to a balance account yet. Contact the Tinulung admin.",
    // ---- Driver profile editing: email / phone / password (11 Dec 2026) ----
    "srv.driver.email_unchanged": "That email is already registered to this account.",
    "srv.driver.email_taken": "That email is already used by another account.",
    "srv.driver.no_phone":
      "This account has no registered phone number to receive a verification code.",
    "srv.driver.email_otp_unavailable":
      "Email change verification is not available yet — try again later.",
    "srv.driver.password_too_short": "New password must be at least 8 characters.",
    "srv.driver.password_too_long":
      "New password is too long (max 128 characters).",
    "srv.driver.password_mismatch": "Password confirmation does not match.",
    "srv.driver.password_same_as_old":
      "New password must be different from the old password.",
    "srv.driver.password_saved": "Password saved.",
    "srv.driver.password_not_set_exists":
      "Password was not set because this number is already registered — set a password after signing in with OTP.",
    "srv.driver.verification_required":
      "Verify first with your old password or the OTP code sent to your phone.",
    "srv.driver.wrong_current_password": "Old password is wrong.",
    "srv.driver.edit_not_allowed":
      "Profile editing can only change email and phone number.",
    // ---- Registration OTP verification (11 Dec 2026, migration 023) ----
    "srv.driver.phone_not_verified":
      "Verify your phone number with the OTP code before registering.",
    "srv.driver.phone_verified": "Phone number verified.",
    "srv.driver.registration_otp_unavailable":
      "Registration verification is not available yet — try again later.",
    // ---- Real email verification (11 Dec 2026, migration 024) ----
    "srv.email.no_email": "This account doesn't have an email address yet.",
    "srv.email.already_verified": "This email is already verified.",
    "srv.email.not_configured":
      "Email sending isn't configured yet — contact the Tinulung admin.",
    "srv.email.send_failed":
      "Failed to send the verification code. Please try again in a moment.",
    "srv.email.invalid_body": "The 6-digit code is required.",
    "srv.email.no_active_code": "No active code yet. Request a new code.",
    "srv.email.wrong_code": "Wrong code. Check the code you received.",
    "srv.email.too_many_requests":
      "Too many code requests. Try again in 1 hour.",
    "srv.email.too_many_attempts":
      "Too many wrong attempts. Request a new code in 1 hour.",
    "srv.email.cooldown": "Wait {wait} seconds before requesting a new code.",
    "srv.email.code_sent":
      "Verification code sent to your email address.",
    "srv.email.verified": "Email verified.",
    // ---- Admin ----
    "srv.admin.drivers_status_invalid": "status is not valid.",
    "srv.admin.driver_suspended":
      "Driver is SUSPENDED — lift the suspension first via the admin action (not approve).",
    "srv.admin.docs_missing":
      "Required documents not yet approved: {missing}. Approve them per document first via document review.",
    "srv.admin.approve_deprecated_note":
      "This per-driver endpoint is deprecated — use per-document review.",
    "srv.admin.doc_review_status":
      "status must be APPROVED, REJECTED, or EXPIRED.",
    "srv.admin.doc_review_reason":
      "Rejection reason is required (min. 3 characters) so the driver knows what to fix.",
    "srv.admin.doc_not_found": "Document not found for this driver.",
    "srv.admin.doc_review_approved":
      "All required documents are approved — the driver is now APPROVED and can accept orders.",
    "srv.admin.doc_review_rejected":
      "A required document was rejected — the driver is now REJECTED until they re-upload that document.",
    "srv.admin.doc_review_pending":
      "Driver status is now PENDING (some required documents are still not approved).",
    "srv.admin.topup_driver_required": "driver_id is required.",
    "srv.admin.topup_amount_invalid":
      "Top-up amount must be Rp1,000–Rp10,000,000.",
    "srv.admin.topup_driver_not_found": "Driver not found.",
    "srv.admin.topup_driver_not_approved":
      "Top-ups are only for APPROVED drivers.",
    "srv.admin.topup_duplicate":
      "This top-up was already recorded — try again if the balance has not changed.",
    "srv.admin.balance_kind_invalid":
      "kind must be topup or deduction.",
    "srv.admin.deduction_reason":
      "A reason for the deduction is required (min. 3 characters) so the driver knows why their balance was reduced.",
    "srv.admin.deduction_insufficient":
      "The driver's balance is not enough for this deduction.",
    "srv.admin.payouts_status_invalid":
      "status must be REQUESTED, PAID, REJECTED, or ALL.",
    "srv.admin.payout_action_invalid":
      "action must be PAID or REJECTED.",
    "srv.admin.payout_reject_reason":
      "A rejection reason is required (min. 3 characters) so the driver knows why it was rejected.",
    "srv.admin.payout_not_found": "Payout request not found.",
    "srv.admin.payout_not_requested":
      "This payout request was already processed.",
    "srv.admin.payout_insufficient":
      "The driver's balance is not enough for this payout amount.",
    "srv.admin.payout_duplicate":
      "This payout was already marked as paid.",
    // ---- Customer balance payout, admin side (11 Dec 2026) ----
    "srv.admin.customer_payouts_status_invalid":
      "status must be PENDING, PAID, REJECTED, or ALL.",
    "srv.admin.customer_payout_action_invalid":
      "action must be PAID or REJECTED.",
    "srv.admin.customer_payout_reject_reason":
      "A rejection reason is required (min. 3 characters) so the customer knows why it was rejected.",
    "srv.admin.customer_payout_not_found":
      "Customer payout request not found.",
    "srv.admin.customer_payout_not_pending":
      "This customer payout request was already processed.",
    "srv.admin.customer_payout_insufficient":
      "The customer's balance is not enough for this payout amount — status unchanged.",
    "srv.admin.customer_payout_duplicate":
      "This customer payout was already marked as paid.",
    "srv.admin.report_date_invalid":
      "Dates must be YYYY-MM-DD and the start date must not be after the end date.",
    "srv.admin.report_range_too_long":
      "Report range is at most 90 days.",
    "srv.admin.sos_status_invalid":
      "status must be OPEN, RESOLVED, or ALL.",
    "srv.admin.sos_not_found": "SOS not found.",
    "srv.admin.sos_already_resolved": "SOS is already resolved.",
    "srv.admin.orders_status_invalid":
      "status must be one of: {statuses}.",
    "srv.admin.tariff_service_invalid":
      "service_key is unknown. Options: {choices}.",
    "srv.admin.tariff_invalid":
      "base_fare, per_km_rate, minimum_fare, tier_threshold_km, and per_km_rate_after_tier must be numbers >= 0.",
    // ---- T-Food (merchant + menu) ----
    "srv.food.merchant_name_required": "Merchant name is required.",
    "srv.food.merchant_name_too_long": "Merchant name max. 120 characters.",
    "srv.food.merchant_not_found": "Merchant not found.",
    "srv.food.menu_name_required": "Menu name is required.",
    "srv.food.menu_price_invalid": "Menu price must be a number >= 0.",
    "srv.food.menu_not_found": "Menu not found.",
    "srv.food.merchant_required": "merchant_id is required.",
    "srv.food.order_merchant_required":
      "Choose a T-Food merchant first.",
    "srv.food.order_merchant_inactive":
      "The T-Food merchant is no longer active.",
    "srv.food.order_items_required":
      "Choose at least one T-Food menu item.",
    "srv.food.order_item_invalid":
      "A T-Food menu item is unknown / no longer active.",
    "srv.food.order_items_too_many":
      "Too many different menu items in one order (max. {max} items). Reduce the items, then try again.",
    "srv.food.order_qty_too_large":
      "The order quantity is too large (max. {maxPerItem} per item, {maxTotal} items in total). Reduce the quantity, then try again.",
    "srv.food.order_stops_not_allowed":
      "T-Food orders cannot use extra stops — food is delivered straight from the outlet to the destination address.",
    "srv.food.order_price_mismatch":
      "A T-Food menu price changed — please order again.",
    "srv.food.merchant_closed":
      "The outlet is closed right now. Please try again when it opens.",
    "srv.food.menu_unavailable":
      "A menu item is sold out. Please review your order.",
    "srv.food.menu_name_too_long": "Menu name max. 120 characters.",
    "srv.food.menu_deskripsi_too_long":
      "Menu description max. 1,000 characters.",
    "srv.food.menu_tersedia_invalid":
      "Menu tersedia/aktif must be true or false.",
    "srv.food.menu_urutan_invalid":
      "Menu order must be a whole number 0–9999.",
    "srv.food.menu_photo_invalid": "Menu photo must be JPG, PNG, or WebP.",
    "srv.food.menu_photo_too_big": "Menu photo is too large (max 5 MB).",
    "srv.food.menu_photo_not_found": "Menu photo not found.",
    "srv.food.menu_photo_forbidden":
      "This menu photo can only be viewed by its owner or an admin.",
    // ---- T Merchant (merchant account + portal, Batch A) ----
    "srv.merchant.owner_name_required": "Owner name is required.",
    "srv.merchant.phone_invalid":
      "Phone number is not valid (e.g. 812xxxx or +62812xxxx).",
    "srv.merchant.email_invalid": "Invalid email.",
    "srv.merchant.password_too_short": "Password must be at least 8 characters.",
    "srv.merchant.password_too_long": "Password is too long (max. 128 characters).",
    "srv.merchant.password_mismatch": "Password confirmation does not match.",
    "srv.merchant.name_required": "Outlet name is required.",
    "srv.merchant.name_too_long": "Outlet name max. 120 characters.",
    "srv.merchant.address_required": "Outlet address is required.",
    "srv.merchant.telepon_invalid": "Outlet phone number is not valid.",
    "srv.merchant.location_invalid":
      "Location point is not valid. Enter a correct latitude and longitude, or leave both empty.",
    "srv.merchant.bank_required": "Bank name is required.",
    "srv.merchant.account_holder_mismatch_ktp": "The payout account holder name must match the name on the owner's ID card (KTP). Registration is rejected when they differ — please re-check the owner name and account holder name.",
    "srv.merchant.account_number_invalid":
      "Account number must be 5–30 digits.",
    "srv.merchant.account_holder_required": "Account holder name is required.",
    "srv.merchant.phone_not_verified":
      "Phone number is not verified yet. Request an OTP code and verify it before registering.",
    "srv.merchant.phone_or_email_taken":
      "This phone number or email is already registered. Please sign in, or use a different phone/email.",
    "srv.merchant.photo_invalid": "Outlet photo must be JPG, PNG, or WebP.",
    "srv.merchant.photo_too_big": "Outlet photo is too large (max 5 MB).",
    "srv.merchant.photo_not_found": "Outlet photo not found.",
    "srv.merchant.photo_forbidden":
      "This outlet photo can only be viewed by its owner or an admin.",
    "srv.merchant.registered":
      "Merchant registration received. Waiting for admin verification — we will let you know once approved.",
    "srv.merchant.signin_failed":
      "Sign-in failed. Check your phone number and code/password, or register as a merchant first.",
    "srv.merchant.not_linked":
      "This account has no registered outlet yet. Please register as a merchant first.",
    "srv.merchant.use_portal":
      "This is a merchant account. Sign in through the merchant portal at merchant.tinulung.web.id — request a new code there.",
    "srv.merchant.not_found": "Merchant not found.",
    "srv.merchant.status_invalid":
      "Merchant status must be PENDING, APPROVED, REJECTED, or SUSPENDED.",
    "srv.merchant.rejection_reason_required":
      "A rejection reason is required.",
    "srv.merchant.commission_invalid":
      "Commission must be a number between 0 and 100 (percent).",
    "srv.merchant.admin_not_found": "Merchant not found.",
    "srv.merchant.admin_status_invalid":
      "Merchant status must be PENDING, APPROVED, REJECTED, or SUSPENDED.",
    "srv.merchant.admin_review_status_invalid":
      "Review decision must be APPROVED, REJECTED, or SUSPENDED.",
    "srv.merchant.admin_review_reason_required":
      "A rejection reason is required.",
    "srv.merchant.suspended_locked":
      "This outlet is suspended by an admin — changes cannot be saved. Please contact Tinulung admin.",
    "srv.merchant.rejected_locked":
      "This outlet registration was rejected by an admin — data is view-only and cannot be changed. Please contact Tinulung admin.",
    "srv.merchant.bank_step_up_required":
      "Enter the owner's current password to change the payout bank account.",
    "srv.merchant.bank_step_up_failed":
      "The owner password does not match — the bank account was not changed.",
    "srv.merchant.bank_snapshot_notice":
      "Bank account changed. Payouts already queued will still be transferred to the old account (snapshot); the new account applies to later payouts.",
    "srv.merchant.delete_blocked":
      "This merchant cannot be deleted: there is still a non-zero balance, queued/past payouts, or active orders. Settle all of them first.",
    "srv.merchant.admin_review_transition_invalid":
      "Merchant status transition {from} to {to} is not allowed.",
    "srv.merchant.staff_invite_pending":
      "Staff invitation sent as pending. Staff access activates only after the number owner accepts the invitation with a WhatsApp OTP code on the merchant sign-in page.",
    "srv.merchant.staff_invite_limit":
      "Staff invitation limit reached (max. 20 pending and 20 invitations per 24 hours per outlet). Try again later or revoke a pending invitation.",
    "srv.merchant.staff_invite_name_required":
      "Enter your name to accept the staff invitation.",
    "srv.merchant.staff_invite_accepted":
      "Staff invitation accepted. Welcome to the merchant portal.",
    "srv.merchant.jam_operasional_invalid":
      "Opening hours are not valid. Fill each day (1=Monday..7=Sunday) with open/close times in HH:MM format, or leave closed days empty.",
    "srv.merchant.tutup_sementara_invalid":
      "Temporary closure time is not valid — it must be a future time.",
    "srv.merchant.is_open_invalid": "is_open must be true or false.",
    "srv.merchant.no_changes": "No changes were sent.",
    // ---- Branches + staff roles (Batch F Phase 1) ----
    "srv.merchant.role_forbidden":
      "Your role at this outlet does not have access to that. Ask the outlet owner if you need more access.",
    "srv.merchant.branch_parent_not_approved":
      "A branch can only be added from an outlet that an admin has approved.",
    "srv.merchant.branch_created":
      "Branch submitted and waiting for admin verification before it appears to customers.",
    "srv.merchant.staff_role_invalid":
      "Staff role must be MANAGER or STAFF.",
    "srv.merchant.staff_name_required":
      "Staff name is required for a number that does not have an account yet.",
    "srv.merchant.staff_phone_taken_role":
      "This number is already registered as a customer/driver, so it cannot become outlet staff. Use another number that is unregistered or already a merchant account.",
    "srv.merchant.staff_is_owner":
      "This number belongs to the outlet owner, so it already has full access.",
    "srv.merchant.staff_not_found": "Staff member not found.",
    "srv.merchant.staff_invited":
      "Staff member added. They sign in to the merchant portal with a WhatsApp OTP code sent to their number.",
    "srv.merchant.staff_role_changed":
      "This number is already staff at this outlet — their role was changed to the newly invited role.",
    "srv.merchant.staff_already":
      "This number is already staff at this outlet with the same role — nothing changed.",
    // ---- Merchant self-service promos (Batch F Phase 2) ----
    "srv.merchant.promo_not_found": "Promo not found.",
    "srv.merchant.promo_name_required": "Promo name is required.",
    "srv.merchant.promo_name_too_long": "Promo name is at most 120 characters.",
    "srv.merchant.promo_percent_invalid":
      "Discount percent must be a whole number from 1 to 90.",
    "srv.merchant.promo_min_invalid":
      "Minimum spend must be a whole number from Rp0 to Rp100,000,000.",
    "srv.merchant.promo_max_invalid":
      "Maximum discount must be a whole number above Rp0 (or leave it empty for no cap).",
    "srv.merchant.promo_period_invalid":
      "Promo period is not valid. The end time must be after the start time.",
    "srv.merchant.promo_period_too_long":
      "Promo period is at most 1 year.",
    "srv.merchant.promo_quota_invalid":
      "Quota must be a whole number above 0 (or leave it empty for no quota).",
    "srv.merchant.promo_quota_below_used":
      "The new quota can't be below the quota already used.",
    "srv.merchant.promo_active_invalid": "aktif must be true or false.",
    // ---- Eatery reviews + reports (Batch F Phase 3) ----
    "srv.merchant.review_stars_invalid": "Stars must be a whole number from 1 to 5.",
    "srv.merchant.review_comment_too_long": "Review comments can be at most 1000 characters.",
    "srv.merchant.review_only_owner": "Only the order owner can review the eatery.",
    "srv.merchant.review_only_completed": "Eatery reviews are only for completed orders.",
    "srv.merchant.review_not_food": "This is not a T-Food order, so there is no eatery to review.",
    "srv.merchant.review_duplicate": "You already reviewed the eatery for this order. Reviews can't be changed.",
    "srv.merchant.review_not_found": "Review not found.",
    "srv.merchant.review_reply_required": "The eatery reply is required.",
    "srv.merchant.review_reply_too_long": "Eatery replies can be at most 1000 characters.",
    "srv.merchant.review_reply_duplicate": "This review has already been replied to. Replies are one-time and can't be changed.",
    "srv.merchant.review_hidden": "This review was hidden by an admin and can't be replied to.",
    "srv.merchant.review_no_reply": "This review has no eatery reply yet.",
    "srv.merchant.review_moderation_invalid": "target must be review or reply, and action must be hide or show.",
    "srv.merchant.review_moderation_reason_required": "A reason is required to hide content.",
    "srv.merchant.review_moderation_reason_too_long": "Moderation reasons can be at most 500 characters.",
    "srv.merchant.review_table_missing": "Eatery reviews aren't available yet. Try again later.",
    "srv.merchant.report_range_invalid": "Report range must be today, 7d, or 30d.",
    "srv.food.merchant_promo_unavailable":
      "That eatery promo is no longer available or its discount changed. Check the total again, then book again.",
    // ---- Incoming merchant orders (Batch C) ----
    "srv.merchant.order_action_invalid":
      "action must be accept, preparing, ready, or reject.",
    "srv.merchant.order_not_found": "Order not found.",
    "srv.merchant.order_transition_invalid":
      "An order with merchant status {status} cannot perform this action.",
    "srv.merchant.order_window_not_open":
      "This scheduled order cannot be responded to yet — the response window opens 30 minutes before its scheduled time.",
    "srv.merchant.order_expired":
      "The response time for this order has run out — the order was cancelled automatically.",
    "srv.merchant.order_not_active":
      "This order is no longer active (status {status}).",
    "srv.merchant.prep_minutes_invalid":
      "prep_minutes must be an integer between 5 and 120 (estimated cooking time).",
    "srv.merchant.reject_reason_invalid":
      "The rejection reason must be one of: MENU_HABIS, WARUNG_TUTUP, TERLALU_RAMAI, LAINNYA.",
    "srv.dispatch.merchant_not_ready":
      "The outlet has not finished preparing the order yet — a driver will be searched once it is ready.",
    "srv.dispatch.merchant_timeout":
      "The outlet did not respond in time — the order was cancelled.",
    "srv.food.note_too_long": "The note for the outlet is max. 200 characters.",
    // ---- Wallet / Saldo ----
    "srv.wallet.forbidden_view": "You can only view your own balance.",
    "srv.wallet.topup_forbidden": "Top-up is only for your own account.",
    "srv.wallet.topup_amount": "amount must be Rp{min}–Rp{max}.",
    "srv.wallet.topup_key_required":
      "idempotency_key is required (from the client, unique per top-up attempt).",
    "srv.wallet.gateway_invalid": "gateway must be 'duitku' or 'dana'.",
    "srv.wallet.topup_duplicate":
      "This top-up was already recorded (same idempotency_key). Balance has not increased; payment has not been processed.",
    "srv.wallet.topup_pending":
      "Top-up recorded as PENDING_GATEWAY. The production payment gateway is not connected yet, so the balance has not increased and the payment has not been processed. Do not claim the top-up succeeded until the gateway is live.",
    "srv.wallet.gateway_not_configured":
      "Gateway {gateway} is not configured (env credentials are not set). The top-up is only recorded as intent; the balance has not increased and there is no payment page.",
    "srv.wallet.topup_table_missing":
      "Gateway top-up table has not been created (migration 005 has not been run). The top-up is only recorded as intent; the balance has not increased.",
    "srv.wallet.invoice_created":
      "Gateway invoice created. Balance will only increase after the gateway payment is completed and a verified callback is received.",
    "srv.wallet.gateway_invoice_failed":
      "Gateway {gateway} failed to create the payment page. Please try again shortly.",
    "srv.wallet.pay_only_owner": "Only the order owner may pay.",
    "srv.wallet.pay_wrong_status":
      "Order with status {status} cannot be paid with Saldo yet (pay after COMPLETED).",
    "srv.wallet.pay_no_driver":
      "An order without a driver cannot be paid with Saldo.",
    "srv.wallet.pay_invalid_fare": "Total fare is not valid.",
    "srv.wallet.pay_insufficient":
      "Insufficient balance (balance Rp{balance}, need Rp{total}).",
    "srv.wallet.tx_forbidden":
      "You can only view your own wallet transactions.",
    "srv.wallet.tx_ref_type": "ref_type must be one of: {types}.",
    // ---- Customer balance payout (11 Dec 2026) ----
    "srv.wallet.payout_amount_invalid":
      "Payout amount must be at least Rp25,000 and must not exceed your balance.",
    "srv.wallet.payout_bank_required":
      "Bank name, account number, and account holder name are required.",
    "srv.wallet.payout_insufficient":
      "Your balance is not enough for this payout amount.",
    "srv.wallet.payout_has_active":
      "You still have one payout request waiting to be processed — wait until it is done first.",
    // ---- Points ----
    "srv.points.forbidden": "You can only view your own points.",
    "srv.points.unavailable": "Points system is not available yet.",
    "srv.points.redeem_invalid":
      "Points amount must be at least 100 and a multiple of 100.",
    "srv.points.redeem_key_required":
      "idempotency_key is required (from the client, unique per redemption attempt).",
    "srv.points.insufficient": "Not enough points for this redemption.",
    // ---- Saved places ----
    "srv.place.type_invalid":
      "Address type must be PERSONAL or BUSINESS.",
    "srv.place.name_required": "Address name is required.",
    "srv.place.name_too_long":
      "Address name must be at most {max} characters.",
    "srv.place.address_required": "Address is required.",
    "srv.place.lat_invalid":
      "Latitude must be a number between -90 and 90.",
    "srv.place.lng_invalid":
      "Longitude must be a number between -180 and 180.",
    "srv.place.latlng_pair":
      "Latitude and longitude must be filled in as a pair.",
    "srv.place.category_too_long":
      "Category must be at most {max} characters.",
    "srv.place.unavailable": "Saved addresses are not available yet.",
    "srv.place.not_found": "Address not found.",
    "srv.place.no_changes": "No fields were changed.",
    // ---- Vouchers ----
    "srv.promo.service_unknown":
      "service_key is unknown or has no tariff yet (T-Food is coming soon).",
    "srv.promo.distance_invalid":
      "distance_km must be a number greater than 0.",
    "srv.promo.unknown": "Unknown voucher.",
    "srv.promo.not_available": "Voucher is not available yet.",
    "srv.promo.not_eligible":
      "Voucher {title} does not apply to this order.",
    "srv.promo.min_order":
      "Voucher {title} only applies when the total fare is at least Rp{min}.",
    // ---- Ratings ----
    "srv.rating.stars_invalid": "stars must be an integer from 1–5.",
    "srv.rating.tip_invalid": "tip must be a number >= 0.",
    "srv.rating.tip_gateway_not_configured":
      "QRIS payment is not available yet (the Duitku gateway is not configured). The tip was not recorded — please choose Balance or try again later.",
    "srv.rating.tip_gateway_invoice_failed":
      "Failed to create the QRIS payment page. The tip was not recorded — please try again shortly.",
    "srv.rating.tip_table_missing":
      "The tip payment table has not been created yet (migration 025 has not been applied). The tip was not recorded.",
    "srv.rating.tip_action_invalid": "Invalid tip action.",
    "srv.rating.tip_not_pending":
      "There is no QRIS tip waiting for payment for this order.",
    "srv.rating.tip_retry_gateway_not_configured":
      "QRIS payment is not available yet (the Duitku gateway is not configured). Your tip is still recorded — please pay with Balance or try again later.",
    "srv.rating.tip_retry_invoice_failed":
      "Failed to create a new QRIS payment page. Your tip is still recorded — please try again shortly or pay with Balance.",
    "srv.rating.only_completed": "Ratings are only for COMPLETED orders.",
    "srv.rating.only_owner": "Only the order owner may rate.",
    "srv.rating.only_driver": "Only that order's driver may rate.",
    "srv.rating.no_reviewee": "There is no other party to rate.",
    "srv.rating.self": "You cannot rate yourself.",
    "srv.rating.duplicate":
      "One reviewer may only submit one rating per order.",
    "srv.rating.params_required":
      "The driver_id or order_id parameter is required.",
    "srv.rating.forbidden_view":
      "You don't have permission to view this order's ratings.",
    // ---- Realtime ----
    "srv.realtime.not_configured":
      "Realtime is not configured yet (Pusher env is not set). Use regular polling.",
    "srv.realtime.socket_invalid": "socket_id is not valid.",
    "srv.realtime.channel_invalid": "channel_name is not valid.",
    "srv.realtime.channel_forbidden":
      "This channel is only for that order's customer & driver.",
    // ---- SOS ----
    "srv.sos.user_id_mismatch":
      "user_id does not match the login session.",
    "srv.sos.user_role_mismatch":
      "user_role does not match the login session.",
    "srv.sos.order_not_found": "order_id not found.",
    "srv.sos.recorded_note":
      "SOS recorded as OPEN. An admin will follow up.",
    "srv.sos.forbidden_view": "You can only view your own SOS alerts.",
    "srv.sos.throttled":
      "Too many SOS signals in the last hour — your earlier signal is already recorded and being followed up by an admin. If it is urgent, call the emergency numbers.",
    // ---- Public tariffs ----
    "srv.tariff.note":
      "Example total for a 5 km distance. The exact total is calculated when the order is created.",
    // ---- Fare quote (POST/GET /fare-quote, Package F) ----
    "srv.farequote.items_invalid":
      "items must contain 1–32 fare requests.",
    "srv.farequote.item_invalid":
      "Each item must contain service and km (a number from 0–500).",
    "srv.farequote.rate_limited":
      "Too many fare requests — wait a moment and try again.",
    // ---- Common (dbErrorResponse helper in tinulung-helpers.js) ----
    "srv.common.db_not_configured":
      "Sign-in service is having trouble, please try again shortly.",
    "srv.common.csrf_forbidden":
      "Request rejected because it came from another site. Reload the Tinulung page and try again.",
    "srv.common.db_busy": "Server is busy, please try again shortly.",
    "srv.common.internal": "Server error.",
  },
};

// serverErr(lang, key, vars): terjemahan bahasa aktif; fallback ke 'id',
// lalu ke key itu sendiri bila tidak ada di kedua bahasa. Placeholder
// {nama} diganti dari vars (mis. {status}, {title}, {min}).
export function serverErr(lang, key, vars = null) {
  const dict = serverErrorDict[lang] || serverErrorDict.id;
  let text = dict[key];
  if (text === undefined && lang !== "id") text = serverErrorDict.id[key];
  if (text === undefined) return key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value ?? ""));
    }
  }
  return text;
}

// Pesan persis dari tinulung-doc-storage.js (validateDocumentFile tidak
// mengembalikan kode — hanya { ok, error }) dipetakan ke kunci kamus.
// Bila pesan tidak dikenal (mis. batas ukuran berubah), kembalikan pesan
// apa adanya supaya tidak ada teks yang hilang.
const LIB_MESSAGE_KEYS = {
  "Nama file wajib diisi.": "srv.driver.file_invalid_name",
  "Jenis file tidak didukung. Pakai JPG, PNG, WebP, atau PDF.":
    "srv.driver.file_invalid_type",
  "File kosong / tidak terbaca.": "srv.driver.file_empty",
  "File terlalu besar (maks 5 MB).": "srv.driver.file_too_big",
};

export function serverErrForMessage(lang, message) {
  const key = LIB_MESSAGE_KEYS[message];
  return key ? serverErr(lang, key) : message;
}

// Pesan error voucher (tinulung-promos.js, tidak boleh diedit): dipetakan
// dari kode + data promo yang sudah ada di route. PROMO_NOT_ELIGIBLE
// punya beberapa penyebab (layanan tidak berlaku / minimal order /
// pengguna baru / sudah dipakai); hanya minimal order yang bisa dibedakan
// dari route (promo.minOrder vs total tarif) — sisanya memakai pesan umum
// (judul voucher ikut ditampilkan). Mengembalikan null bila kode tidak
// dikenal — pemanggil memakai pesan asal sebagai fallback.
export function promoErrorMessage(lang, promo, totalFare, code) {
  if (code === "INVALID_PROMO") return serverErr(lang, "srv.promo.unknown");
  if (code === "PROMO_NOT_AVAILABLE")
    return serverErr(lang, "srv.promo.not_available");
  if (code !== "PROMO_NOT_ELIGIBLE") return null;
  const title = promo
    ? lang === "en"
      ? (promo.title_en ?? promo.title)
      : promo.title
    : "";
  if (promo && promo.minOrder && totalFare < promo.minOrder) {
    return serverErr(lang, "srv.promo.min_order", {
      title,
      min: promo.minOrder.toLocaleString("id-ID"),
    });
  }
  return serverErr(lang, "srv.promo.not_eligible", { title });
}
