// Topik Bantuan & Laporan Tinulung (pola halaman "Bantuan"
// aplikasi ojek referensi, identitas biru Tinulung).
//
// SUMBER JAWABAN — bukan karangan:
// - Pertanyaan/jawaban FAQ lama (app/tanya-jawab/page.jsx sebelum
//   dibangun ulang), dengan ANGKA TARIF DIKOREKSI ke tarif live
//   saat ini (FAQ lama masih memakai tarif lama 80% Nujek, mis.
//   T-Bike 5 km Rp19.360 dan Hemat 5 km Rp42.240 — keduanya sudah
//   tidak berlaku; tarif live: T-Bike 5 km Rp16.250, Hemat 5 km
//   Rp30.500, XL 5 km Rp36.600, Delivery Motor 5 km Rp9.750,
//   Delivery Mobil 5 km Rp22.875). Skema "80% dari Nujek" juga
//   sudah diganti skema tarif di bawah ojek online besar, jadi jawaban itu ditulis
//   ulang mengikuti skema yang live. Jawaban WhatsApp juga
//   diperbarui (form pemesanan lama sudah dihapus; pemesanan kini
//   lewat Pesan Cepat).
// - Fakta lain diambil dari fitur yang sudah live: Poin Tinulung
//   (migrasi 013), 2 voucher Promo & Voucher (app/lib/promos.js),
//   chat per-order dari detail Aktivitas, SOS 112/110/118/119,
//   wilayah Karesidenan Madiun, akun + OTP + keamanan akun.
// - Topik tanpa jawaban FAQ lama mendapat penjelasan jujur singkat
//   + tautan "Hubungi kami" (cs@bakulanku.web.id) di tampilan detail.
//
// DUA BAHASA (i18n, 10 Des 2026): tiap topik punya `label_en`
// sejajar `label`; tiap pertanyaan punya `q_en`/`a_en` sejajar
// `q`/`a`. Angka tarif dan "Rp" TIDAK diterjemahkan — nilainya
// sama persis di kedua bahasa. HelpCenter memilih versi Inggris
// bila bahasa aktif "en" dan field _en terisi, bila tidak
// fallback ke Indonesia.

export const CONTACT_EMAIL = "cs@bakulanku.web.id";

export const HELP_TOPICS = [
  {
    id: "t-bike",
    label: "T-Bike",
    label_en: "T-Bike",
    icon: "motor",
    faqs: [
      {
        q: "Berapa tarif T-Bike?",
        q_en: "What is the T-Bike fare?",
        a: "Total tarif T-Bike dihitung dari jarak perjalananmu. Contoh total: 5 km Rp16.250, 10 km Rp27.500. Total untuk jarakmu tampil langsung saat memesan, sebelum order dikirim.",
        a_en:
          "The total T-Bike fare is calculated from your trip distance. Example totals: 5 km Rp16.250, 10 km Rp27.500. The total for your distance is shown directly when you book, before the order is sent.",
      },
      {
        q: "Apa itu T-Bike Comfort?",
        q_en: "What is T-Bike Comfort?",
        a: "T-Bike Comfort dilayani driver bermotor besar (NMAX, PCX, Aerox, ADV, Vario 160, dan sejenisnya) dengan tarif 1,05× T-Bike. Contoh total: 5 km Rp17.065, 10 km Rp28.880.",
        a_en:
          "T-Bike Comfort is served by drivers on larger motorcycles (NMAX, PCX, Aerox, ADV, Vario 160, and similar) at 1,05× the T-Bike fare. Example totals: 5 km Rp17.065, 10 km Rp28.880.",
      },
      {
        q: "Bagaimana tarif dihitung?",
        q_en: "How is the fare calculated?",
        a: "Total tarif dihitung dari jarak perjalanan dan tampil langsung di menu pemesanan sebelum order dikirim — tidak perlu menghitung sendiri. Tidak ada surge price.",
        a_en:
          "The total fare is calculated from the trip distance and shown directly in the booking menu before the order is sent — no need to calculate it yourself. There is no surge pricing.",
      },
    ],
  },
  {
    id: "t-car",
    label: "T-Car",
    label_en: "T-Car",
    icon: "car",
    faqs: [
      {
        q: "Berapa tarif T-Car?",
        q_en: "What is the T-Car fare?",
        a: "Contoh total tarif T-Car Hemat: 5 km Rp30.500, 10 km Rp50.000. Total untuk jarakmu tampil langsung saat memesan, sebelum order dikirim.",
        a_en:
          "Example T-Car Hemat total fares: 5 km Rp30.500, 10 km Rp50.000. The total for your distance is shown directly when you book, before the order is sent.",
      },
      {
        q: "Apa bedanya varian T-Car Hemat dan XL?",
        q_en: "What is the difference between T-Car Hemat and XL?",
        a: "T-Car Hemat untuk maks. 4 penumpang dengan mobil standar. T-Car XL kabinnya lebih lega, maks. 6 penumpang dan bagasi lebih besar, tarifnya 1,2× Hemat. Contoh total T-Car XL: 5 km Rp36.600, 10 km Rp60.000.",
        a_en:
          "T-Car Hemat is for up to 4 passengers in a standard car. T-Car XL has a roomier cabin, up to 6 passengers and a larger trunk, at 1,2× the Hemat fare. Example T-Car XL totals: 5 km Rp36.600, 10 km Rp60.000.",
      },
      {
        q: "Apakah T-Car bisa untuk perjalanan antarkota?",
        q_en: "Can T-Car be used for intercity trips?",
        a: "Bisa. Wilayah order Tinulung mencakup Karesidenan Madiun dan bisa keluar kota untuk penumpang — contohnya Pacitan ke Madiun atau Ngawi.",
        a_en:
          "Yes. Tinulung's order area covers the Madiun Residency and can go out of town for passengers — for example Pacitan to Madiun or Ngawi.",
      },
    ],
  },
  {
    id: "t-delivere",
    label: "T-Delivere",
    label_en: "T-Delivere",
    icon: "box",
    faqs: [
      {
        q: "Berapa tarif T-Delivere?",
        q_en: "What is the T-Delivere fare?",
        a: "Delivery Motor: 5 km Rp9.750, 10 km Rp16.500. Delivery Mobil: 5 km Rp22.875, 10 km Rp37.500. Total untuk jarakmu tampil langsung saat memesan.",
        a_en:
          "Delivery Motor: 5 km Rp9.750, 10 km Rp16.500. Delivery Mobil: 5 km Rp22.875, 10 km Rp37.500. The total for your distance is shown directly when you book.",
      },
      {
        q: "Apa itu T-Delivere Hemat (Same Day)?",
        q_en: "What is T-Delivere Hemat (Same Day)?",
        a: "Pengiriman hemat yang sampai di hari yang sama (6–8 jam), tarifnya 70% Delivery Motor. Maksimal 5 kg dan maksimal 15 km — berat wajib diisi saat memesan.",
        a_en:
          "An affordable delivery that arrives the same day (6–8 hours), at 70% of the Delivery Motor fare. Maximum 5 kg and maximum 15 km — weight must be entered when booking.",
      },
      {
        q: "Apakah paket saya bisa dilacak?",
        q_en: "Can I track my package?",
        a: "Ya, status pesanan bisa dipantau dari menu Aktivitas, dan kamu bisa chat dengan driver dari detail order saat pengiriman sedang berjalan.",
        a_en:
          "Yes, the order status can be monitored from the Activity menu, and you can chat with the driver from the order detail while the delivery is in progress.",
      },
    ],
  },
  {
    id: "t-mart",
    label: "T-Mart",
    label_en: "T-Mart",
    icon: "tag",
    faqs: [
      {
        q: "Apa itu T-Mart?",
        q_en: "What is T-Mart?",
        a: "T-Mart adalah layanan belanja di toko yang kamu tunjuk — driver membelikan barangnya dan mengantar ke alamatmu. Ongkirnya sama dengan Delivery Motor.",
        a_en:
          "T-Mart is a shopping service at a store you choose — the driver buys the items and delivers them to your address. The delivery fee is the same as Delivery Motor.",
      },
      {
        q: "Bagaimana cara membayar barangnya?",
        q_en: "How do I pay for the items?",
        a: "Biaya barang dibayar tunai ke driver saat barang diterima. Ongkir dibayar seperti biasa (Tunai, QRIS, atau Saldo Bakulanku).",
        a_en:
          "The cost of the items is paid in cash to the driver when the items are received. The delivery fee is paid as usual (Cash, QRIS, or Saldo Bakulanku).",
      },
    ],
  },
  {
    id: "t-shop",
    label: "T-Shop",
    label_en: "T-Shop",
    icon: "briefcase",
    faqs: [
      {
        q: "Apa itu T-Shop?",
        q_en: "What is T-Shop?",
        a: "T-Shop adalah layanan personal shopper — driver berbelanja sesuai daftar belanjamu di toko yang kamu tunjuk. Ongkirnya Delivery Motor + Rp5.000.",
        a_en:
          "T-Shop is a personal shopper service — the driver shops according to your shopping list at a store you choose. The delivery fee is Delivery Motor + Rp5.000.",
      },
      {
        q: "Bagaimana cara membayar barangnya?",
        q_en: "How do I pay for the items?",
        a: "Sama seperti T-Mart: biaya barang dibayar tunai ke driver saat barang diterima.",
        a_en:
          "Just like T-Mart: the cost of the items is paid in cash to the driver when the items are received.",
      },
    ],
  },
  {
    id: "t-food",
    label: "T-Food",
    label_en: "T-Food",
    icon: "food",
    faqs: [
      {
        q: "Apa itu T-Food?",
        q_en: "What is T-Food?",
        a: "T-Food adalah layanan pemesanan makanan Tinulung yang sudah bisa dipesan: buka menu Pesan Cepat, pilih warung yang tersedia, pilih menunya, lalu ongkir dan total bayar tampil di menu pemesanan sebelum order dikirim. Warung yang tampil mengikuti warung yang sudah terdaftar di Tinulung.",
        a_en:
          "T-Food is Tinulung's food ordering service and is ready to book: open the Quick Order menu, pick an available food stall, choose from its menu, and the delivery fee and total to pay are shown in the booking menu before the order is sent. The stalls shown are those registered with Tinulung.",
      },
    ],
  },
  {
    id: "sering-dicari",
    label: "Topik yang sering dicari",
    label_en: "Frequently searched topics",
    icon: "target",
    faqs: [
      {
        q: "Bagaimana tarif dihitung?",
        q_en: "How is the fare calculated?",
        a: "Total tarif dihitung dari jarak perjalanan dan tampil langsung di menu pemesanan sebelum order dikirim — tidak perlu menghitung sendiri. Tidak ada surge price.",
        a_en:
          "The total fare is calculated from the trip distance and shown directly in the booking menu before the order is sent — no need to calculate it yourself. There is no surge pricing.",
      },
      {
        q: "Metode bayar apa saja yang diterima?",
        q_en: "What payment methods are accepted?",
        a: "Tunai, QRIS (semua e-wallet & mobile banking), dan Saldo Bakulanku — saldo yang sama dengan akun tokomu di bakulanku.web.id.",
        a_en:
          "Cash, QRIS (all e-wallets & mobile banking), and Saldo Bakulanku — the same balance as your store account at bakulanku.web.id.",
      },
      {
        q: "Berapa perkiraan jarak perjalanan saya?",
        q_en: "What is the estimated distance of my trip?",
        a: "Jarak dihitung otomatis dari rute jalan (TomTom) begitu kamu memilih alamat jemput dan tujuan dari saran yang muncul — total tarif langsung terhitung dari jarak itu.",
        a_en:
          "The distance is calculated automatically from the road route (TomTom) once you pick the pickup and destination addresses from the suggestions that appear — the total fare is calculated directly from that distance.",
      },
      {
        q: "Kapan bisa pesan lewat WhatsApp?",
        q_en: "When can I order via WhatsApp?",
        a: "Pemesanan utama lewat menu Pesan Cepat di website ini — pilih jemput dan tujuan, lalu pesan langsung dari sana. Nomor WhatsApp admin sedang disiapkan dan akan diumumkan — setelah itu pemesanan lewat WhatsApp bisa dipakai.",
        a_en:
          "The main way to order is through the Quick Order menu on this website — pick pickup and destination, then order directly from there. The admin WhatsApp number is being prepared and will be announced — after that, ordering via WhatsApp can be used.",
      },
    ],
  },
  {
    id: "keamanan",
    label: "Keamanan dan keadaan darurat",
    label_en: "Safety and emergencies",
    icon: "shield",
    faqs: [
      {
        q: "Bagaimana cara menghubungi bantuan darurat saat perjalanan?",
        q_en: "How do I reach emergency help during a trip?",
        a: "Gunakan tombol SOS di detail perjalanan (menu Aktivitas) saat trip sedang berjalan. Nomor darurat umum: 112 (darurat), 110 (polisi), 118 (ambulans), 119 (darurat medis/PSC 119).",
        a_en:
          "Use the SOS button in the trip detail (Activity menu) while the trip is in progress. General emergency numbers: 112 (emergency), 110 (police), 118 (ambulance), 119 (medical emergency/PSC 119).",
      },
      {
        q: "Apakah driver Tinulung terverifikasi?",
        q_en: "Are Tinulung drivers verified?",
        a: "Ya, driver melewati proses verifikasi admin sebelum bisa menerima order.",
        a_en:
          "Yes, drivers go through an admin verification process before they can accept orders.",
      },
    ],
  },
  {
    id: "akun",
    label: "Akun",
    label_en: "Account",
    icon: "user",
    faqs: [
      {
        q: "Bagaimana cara masuk atau daftar?",
        q_en: "How do I sign in or register?",
        a: "Kamu bisa masuk atau daftar lewat email dan kata sandi, akun Google, atau nomor HP (OTP WhatsApp) di halaman Masuk/Daftar. Satu akun Bakulanku adalah satu akun Tinulung — nama dan saldo yang sama.",
        a_en:
          "You can sign in or register with email and password, a Google account, or a phone number (WhatsApp OTP) on the Sign In/Register page. One Bakulanku account is one Tinulung account — the same name and balance.",
      },
      {
        q: "Bagaimana cara mengubah nama atau nomor HP?",
        q_en: "How do I change my name or phone number?",
        a: "Buka Profil → Ubah profil. Nama bisa langsung disimpan; nomor HP baru perlu diverifikasi dulu lewat kode OTP WhatsApp yang dikirim ke nomor tersebut.",
        a_en:
          "Open Profile → Edit profile. Your name can be saved directly; a new phone number must first be verified with the WhatsApp OTP code sent to that number.",
      },
      {
        q: "Bagaimana cara mengganti kata sandi?",
        q_en: "How do I change my password?",
        a: "Buka Keamanan akun → Ganti kata sandi. Kode verifikasi dikirim lewat WhatsApp ke nomor HP terdaftar, lalu kata sandi baru bisa dibuat. Setelah berhasil, semua sesi lain dicabut dan kamu perlu masuk lagi.",
        a_en:
          "Open Account security → Change password. A verification code is sent via WhatsApp to your registered phone number, then a new password can be created. After it succeeds, all other sessions are signed out and you need to sign in again.",
      },
    ],
  },
  {
    id: "masalah-aplikasi",
    label: "Masalah pada aplikasi",
    label_en: "App problems",
    icon: "smartphone",
    faqs: [
      {
        q: "Halaman tidak bisa dimuat atau tombol tidak merespons, apa yang harus dilakukan?",
        q_en: "The page won't load or a button doesn't respond — what should I do?",
        a: "Coba muat ulang halaman dan pastikan koneksi internetmu stabil. Bila masih bermasalah, catat langkah yang kamu lakukan dan hubungi kami lewat email di bawah — kami akan bantu.",
        a_en:
          "Try reloading the page and make sure your internet connection is stable. If it still doesn't work, note down the steps you took and contact us via the email below — we'll help.",
      },
      {
        q: "Peta tidak tampil saat memesan?",
        q_en: "The map doesn't show when booking?",
        a: "Peta memakai TomTom dan butuh koneksi internet. Coba muat ulang halaman Pesan Cepat. Bila tetap tidak tampil, kamu tetap bisa mengetik alamat jemput dan tujuan — saran alamat akan muncul saat mengetik.",
        a_en:
          "The map uses TomTom and needs an internet connection. Try reloading the Quick Order page. If it still doesn't show, you can still type the pickup and destination addresses — address suggestions will appear as you type.",
      },
    ],
  },
  {
    id: "saldo",
    label: "Saldo Bakulanku",
    label_en: "Saldo Bakulanku",
    icon: "wallet",
    faqs: [
      {
        q: "Apa itu Saldo Bakulanku?",
        q_en: "What is Saldo Bakulanku?",
        a: "Saldo Bakulanku adalah dompet digitalmu — saldo yang sama dengan akun tokomu di bakulanku.web.id — yang bisa dipakai membayar pesanan Tinulung.",
        a_en:
          "Saldo Bakulanku is your digital wallet — the same balance as your store account at bakulanku.web.id — that can be used to pay for Tinulung orders.",
      },
      {
        q: "Bagaimana cara isi saldo?",
        q_en: "How do I top up my balance?",
        a: "Buka Dompet (menu Bayar di bawah) → Isi saldo, lalu ikuti langkah di sana.",
        a_en:
          "Open Wallet (the Pay menu below) → Top up balance, then follow the steps there.",
      },
      {
        q: "Apakah saldo bisa dipakai untuk semua layanan?",
        q_en: "Can the balance be used for all services?",
        a: "Ya, Saldo Bakulanku bisa dipakai membayar semua layanan Tinulung yang bisa dipesan.",
        a_en:
          "Yes, Saldo Bakulanku can be used to pay for all Tinulung services that can be booked.",
      },
    ],
  },
  {
    id: "poin",
    label: "Poin Tinulung",
    label_en: "Poin Tinulung",
    icon: "star",
    faqs: [
      {
        q: "Bagaimana cara mendapatkan poin?",
        q_en: "How do I earn points?",
        a: "Pendaftaran akun baru mendapat +100 poin. Setiap order yang selesai memberi +1 poin per Rp1.000 total tarif.",
        a_en:
          "Registering a new account earns +100 points. Every completed order gives +1 point per Rp1.000 of total fare.",
      },
      {
        q: "Bagaimana cara menukar poin?",
        q_en: "How do I redeem points?",
        a: "100 poin bisa ditukar menjadi Rp1.000 Saldo — minimal 100 poin dan kelipatan 100. Penukaran dilakukan di menu Dompet, bagian Tukar Poin.",
        a_en:
          "100 points can be redeemed for Rp1.000 of Saldo — minimum 100 points and in multiples of 100. Redemption is done in the Wallet menu, in the Redeem Points section.",
      },
    ],
  },
  {
    id: "promo",
    label: "Tentang Promo",
    label_en: "About Promos",
    icon: "percent",
    faqs: [
      {
        q: "Promo apa saja yang tersedia saat ini?",
        q_en: "What promos are available right now?",
        a: "Ada 2 voucher: Diskon Rp5.000 untuk T-Bike dan T-Car, serta Diskon 50% khusus pengguna baru (maksimum potongan Rp7.000 — ketentuannya ada di S&K masing-masing voucher). Lihat semuanya di menu Promo & Voucher di Profil.",
        a_en:
          "There are 2 vouchers: a Rp5.000 discount for T-Bike and T-Car, and a 50% discount for new users only (maximum discount Rp7.000 — the terms are in each voucher's T&Cs). See them all in the Promo & Voucher menu in Profile.",
      },
      {
        q: "Bagaimana cara memakai voucher?",
        q_en: "How do I use a voucher?",
        a: "Buka menu Promo & Voucher di Profil, ketuk vouchernya untuk melihat syarat & ketentuannya, lalu ketuk Pakai untuk mulai memesan.",
        a_en:
          "Open the Promo & Voucher menu in Profile, tap the voucher to see its terms & conditions, then tap Use to start booking.",
      },
      {
        q: "Apakah saya bisa memasukkan kode promo?",
        q_en: "Can I enter a promo code?",
        a: "Bisa — lewat kolom 'Masukkan kode promo' di halaman Promo & Voucher. Saat ini belum ada kode promo yang berlaku, jadi kode yang dimasukkan akan dinyatakan tidak berlaku.",
        a_en:
          "Yes — via the 'Enter promo code' field on the Promo & Voucher page. There is currently no valid promo code, so any code entered will be declared invalid.",
      },
    ],
  },
  {
    id: "chat",
    label: "Tentang fitur Chat",
    label_en: "About the Chat feature",
    icon: "chat",
    faqs: [
      {
        q: "Bagaimana cara chat dengan driver?",
        q_en: "How do I chat with the driver?",
        a: "Saat perjalanan sedang berjalan, buka detail order di menu Aktivitas — chat dengan driver tersedia di sana.",
        a_en:
          "While the trip is in progress, open the order detail in the Activity menu — chat with the driver is available there.",
      },
      {
        q: "Apakah ada daftar percakapan di menu Chat?",
        q_en: "Is there a conversation list in the Chat menu?",
        a: "Belum. Menu Chat masih segera hadir — daftar percakapan dengan driver akan tampil di sana. Untuk saat ini, chat driver tetap bisa dibuka dari detail order di Aktivitas.",
        a_en:
          "Not yet. The Chat menu is coming soon — the list of conversations with drivers will appear there. For now, driver chat can still be opened from the order detail in Activity.",
      },
    ],
  },
  {
    id: "mitra",
    label: "Gabung jadi Mitra Driver",
    label_en: "Become a Driver Partner",
    icon: "users",
    href: "https://driver.tinulung.web.id/",
    faqs: [],
  },
  {
    id: "tentang",
    label: "Tentang Tinulung",
    label_en: "About Tinulung",
    icon: "help",
    faqs: [
      {
        q: "Apa itu Tinulung?",
        q_en: "What is Tinulung?",
        a: "Tinulung by Bakulanku adalah layanan ojek online di Karesidenan Madiun: T-Bike (motor), T-Car (mobil), T-Delivere (antar paket), T-Mart (belanja), T-Shop (personal shopper), dan T-Food (pemesanan makanan).",
        a_en:
          "Tinulung by Bakulanku is an online ride-hailing service in the Madiun Residency: T-Bike (motorbike), T-Car (car), T-Delivere (package delivery), T-Mart (shopping), T-Shop (personal shopper), and T-Food (food ordering).",
      },
      {
        q: "Di wilayah mana saja Tinulung beroperasi?",
        q_en: "In which areas does Tinulung operate?",
        a: "Wilayah driver mencakup Karesidenan Madiun: Kota Madiun, Kabupaten Madiun, Magetan, Ngawi, Ponorogo, dan Pacitan. Order penumpang bisa antarkota, bukan hanya dalam kota.",
        a_en:
          "The driver area covers the Madiun Residency: Madiun City, Madiun Regency, Magetan, Ngawi, Ponorogo, and Pacitan. Passenger orders can be intercity, not only within the city.",
      },
      {
        q: "Bagaimana cara menghubungi Tinulung?",
        q_en: "How do I contact Tinulung?",
        a: "Lewat email cs@bakulanku.web.id. Nomor WhatsApp admin sedang disiapkan dan akan diumumkan.",
        a_en:
          "Via email at cs@bakulanku.web.id. The admin WhatsApp number is being prepared and will be announced.",
      },
      {
        q: "Peta apa yang dipakai website ini?",
        q_en: "What map does this website use?",
        a: "Peta TomTom — peta di Beranda, Pesan Cepat, dan dashboard memakai TomTom, dan tombol “Buka Rute di TomTom” membuka rute berkendara dari titik jemput ke tujuanmu.",
        a_en:
          "TomTom — the maps on Home, Quick Order, and the dashboard use TomTom, and the “Open Route in TomTom” button opens the driving route from your pickup point to your destination.",
      },
      {
        q: "Di mana saya bisa membaca Ketentuan Layanan Tinulung?",
        q_en: "Where can I read the Tinulung Terms of Service?",
        a: "Di halaman Ketentuan Layanan — tautannya ada di Profil, bagian Lainnya, pada baris “Ketentuan layanan”.",
        a_en:
          "On the Terms of Service page — the link is in Profile, in the Other section, on the “Terms of Service” row.",
      },
    ],
  },
];
