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

export const CONTACT_EMAIL = "cs@bakulanku.web.id";

export const HELP_TOPICS = [
  {
    id: "t-bike",
    label: "T-Bike",
    icon: "motor",
    faqs: [
      {
        q: "Berapa tarif T-Bike?",
        a: "Total tarif T-Bike dihitung dari jarak: dasar Rp5.000 + Rp2.250/km untuk 10 km pertama, lalu Rp2.100/km. Contoh total: 5 km Rp16.250, 10 km Rp27.500. Total untuk jarakmu tampil langsung saat memesan — tidak ada biaya per km yang ditagih terpisah.",
      },
      {
        q: "Apa itu T-Bike Comfort?",
        a: "T-Bike Comfort dilayani driver bermotor besar (NMAX, PCX, Aerox, ADV, Vario 160, dan sejenisnya) dengan tarif 1,05× T-Bike. Contoh total: 5 km Rp17.065, 10 km Rp28.880.",
      },
      {
        q: "Bagaimana tarif dihitung?",
        a: "Total tarif dihitung dari jarak perjalanan dan tampil langsung di menu pemesanan sebelum order dikirim — tidak perlu menghitung sendiri. Tidak ada surge price.",
      },
    ],
  },
  {
    id: "t-car",
    label: "T-Car",
    icon: "car",
    faqs: [
      {
        q: "Berapa tarif T-Car?",
        a: "T-Car Hemat: dasar Rp11.000 + Rp3.900/km untuk 10 km pertama, lalu Rp3.600/km. Contoh total: 5 km Rp30.500, 10 km Rp50.000.",
      },
      {
        q: "Apa bedanya varian T-Car Hemat dan XL?",
        a: "T-Car Hemat untuk maks. 4 penumpang dengan mobil standar. T-Car XL kabinnya lebih lega, maks. 6 penumpang dan bagasi lebih besar, tarifnya 1,2× Hemat. Contoh total T-Car XL: 5 km Rp36.600, 10 km Rp60.000.",
      },
      {
        q: "Apakah T-Car bisa untuk perjalanan antarkota?",
        a: "Bisa. Wilayah order Tinulung mencakup Karesidenan Madiun dan bisa keluar kota untuk penumpang — contohnya Pacitan ke Madiun atau Ngawi.",
      },
    ],
  },
  {
    id: "t-delivere",
    label: "T-Delivere",
    icon: "box",
    faqs: [
      {
        q: "Berapa tarif T-Delivere?",
        a: "Delivery Motor: 5 km Rp9.750, 10 km Rp16.500. Delivery Mobil: 5 km Rp22.875, 10 km Rp37.500. Total untuk jarakmu tampil langsung saat memesan.",
      },
      {
        q: "Apa itu T-Delivere Hemat (Same Day)?",
        a: "Pengiriman hemat yang sampai di hari yang sama (6–8 jam), tarifnya 70% Delivery Motor. Maksimal 5 kg dan maksimal 15 km — berat wajib diisi saat memesan.",
      },
      {
        q: "Apakah paket saya bisa dilacak?",
        a: "Ya, status pesanan bisa dipantau dari menu Aktivitas, dan kamu bisa chat dengan driver dari detail order saat pengiriman sedang berjalan.",
      },
    ],
  },
  {
    id: "t-mart",
    label: "T-Mart",
    icon: "tag",
    faqs: [
      {
        q: "Apa itu T-Mart?",
        a: "T-Mart adalah layanan belanja di toko yang kamu tunjuk — driver membelikan barangnya dan mengantar ke alamatmu. Ongkirnya sama dengan Delivery Motor.",
      },
      {
        q: "Bagaimana cara membayar barangnya?",
        a: "Biaya barang dibayar tunai ke driver saat barang diterima. Ongkir dibayar seperti biasa (Tunai, QRIS, atau Saldo Bakulanku).",
      },
    ],
  },
  {
    id: "t-shop",
    label: "T-Shop",
    icon: "briefcase",
    faqs: [
      {
        q: "Apa itu T-Shop?",
        a: "T-Shop adalah layanan personal shopper — driver berbelanja sesuai daftar belanjamu di toko yang kamu tunjuk. Ongkirnya Delivery Motor + Rp5.000.",
      },
      {
        q: "Bagaimana cara membayar barangnya?",
        a: "Sama seperti T-Mart: biaya barang dibayar tunai ke driver saat barang diterima.",
      },
    ],
  },
  {
    id: "t-food",
    label: "T-Food",
    icon: "food",
    soon: true,
    faqs: [
      {
        q: "Apa itu T-Food?",
        a: "T-Food adalah layanan pemesanan makanan Tinulung — pesan dari warung, resto, dan kafe di Karesidenan Madiun, diantar ke alamatmu. Layanan ini segera hadir, tarifnya menyusul.",
      },
    ],
  },
  {
    id: "sering-dicari",
    label: "Topik yang sering dicari",
    icon: "target",
    faqs: [
      {
        q: "Bagaimana tarif dihitung?",
        a: "Total tarif dihitung dari jarak perjalanan dan tampil langsung di menu pemesanan sebelum order dikirim — tidak perlu menghitung sendiri. Tidak ada surge price.",
      },
      {
        q: "Metode bayar apa saja yang diterima?",
        a: "Tunai, QRIS (semua e-wallet & mobile banking), dan Saldo Bakulanku — saldo yang sama dengan akun tokomu di bakulanku.web.id.",
      },
      {
        q: "Berapa perkiraan jarak perjalanan saya?",
        a: "Jarak dihitung otomatis dari rute jalan (OpenStreetMap) begitu kamu memilih alamat jemput dan tujuan dari saran yang muncul — total tarif langsung terhitung dari jarak itu.",
      },
      {
        q: "Kapan bisa pesan lewat WhatsApp?",
        a: "Pemesanan utama lewat menu Pesan Cepat di website ini — pilih jemput dan tujuan, lalu pesan langsung dari sana. Nomor WhatsApp admin sedang disiapkan dan akan diumumkan — setelah itu pemesanan lewat WhatsApp bisa dipakai.",
      },
    ],
  },
  {
    id: "keamanan",
    label: "Keamanan dan keadaan darurat",
    icon: "shield",
    faqs: [
      {
        q: "Bagaimana cara menghubungi bantuan darurat saat perjalanan?",
        a: "Gunakan tombol SOS di detail perjalanan (menu Aktivitas) saat trip sedang berjalan. Nomor darurat umum: 112 (darurat), 110 (polisi), 118/119 (ambulans).",
      },
      {
        q: "Apakah driver Tinulung terverifikasi?",
        a: "Ya, driver melewati proses verifikasi admin sebelum bisa menerima order.",
      },
    ],
  },
  {
    id: "akun",
    label: "Akun",
    icon: "user",
    faqs: [
      {
        q: "Bagaimana cara masuk atau daftar?",
        a: "Kamu bisa masuk atau daftar lewat email dan kata sandi, akun Google, atau nomor HP (OTP WhatsApp) di halaman Masuk/Daftar. Satu akun Bakulanku adalah satu akun Tinulung — nama dan saldo yang sama.",
      },
      {
        q: "Bagaimana cara mengubah nama atau nomor HP?",
        a: "Buka Profil → Ubah profil. Nama bisa langsung disimpan; nomor HP baru perlu diverifikasi dulu lewat kode OTP WhatsApp yang dikirim ke nomor tersebut.",
      },
      {
        q: "Bagaimana cara mengganti kata sandi?",
        a: "Buka Keamanan akun → Ganti kata sandi. Kode verifikasi dikirim lewat WhatsApp ke nomor HP terdaftar, lalu kata sandi baru bisa dibuat. Setelah berhasil, semua sesi lain dicabut dan kamu perlu masuk lagi.",
      },
    ],
  },
  {
    id: "masalah-aplikasi",
    label: "Masalah pada aplikasi",
    icon: "smartphone",
    faqs: [
      {
        q: "Halaman tidak bisa dimuat atau tombol tidak merespons, apa yang harus dilakukan?",
        a: "Coba muat ulang halaman dan pastikan koneksi internetmu stabil. Bila masih bermasalah, catat langkah yang kamu lakukan dan hubungi kami lewat email di bawah — kami akan bantu.",
      },
      {
        q: "Peta tidak tampil saat memesan?",
        a: "Peta memakai OpenStreetMap dan butuh koneksi internet. Coba muat ulang halaman Pesan Cepat. Bila tetap tidak tampil, kamu tetap bisa mengetik alamat jemput dan tujuan — saran alamat akan muncul saat mengetik.",
      },
    ],
  },
  {
    id: "saldo",
    label: "Saldo Bakulanku",
    icon: "wallet",
    faqs: [
      {
        q: "Apa itu Saldo Bakulanku?",
        a: "Saldo Bakulanku adalah dompet digitalmu — saldo yang sama dengan akun tokomu di bakulanku.web.id — yang bisa dipakai membayar pesanan Tinulung.",
      },
      {
        q: "Bagaimana cara isi saldo?",
        a: "Buka Dompet (menu Bayar di bawah) → Isi saldo, lalu ikuti langkah di sana.",
      },
      {
        q: "Apakah saldo bisa dipakai untuk semua layanan?",
        a: "Ya, Saldo Bakulanku bisa dipakai membayar semua layanan Tinulung yang bisa dipesan.",
      },
    ],
  },
  {
    id: "poin",
    label: "Poin Tinulung",
    icon: "star",
    faqs: [
      {
        q: "Bagaimana cara mendapatkan poin?",
        a: "Pendaftaran akun baru mendapat +100 poin. Setiap order yang selesai memberi +1 poin per Rp1.000 total tarif.",
      },
      {
        q: "Bagaimana cara menukar poin?",
        a: "100 poin bisa ditukar menjadi Rp1.000 Saldo — minimal 100 poin dan kelipatan 100. Penukaran dilakukan di menu Dompet, bagian Tukar Poin.",
      },
    ],
  },
  {
    id: "promo",
    label: "Tentang Promo",
    icon: "percent",
    faqs: [
      {
        q: "Promo apa saja yang tersedia saat ini?",
        a: "Ada 2 voucher: Diskon Rp5.000 untuk T-Bike dan T-Car, serta Diskon 50% khusus pengguna baru (maksimum potongan Rp7.000 — ketentuannya ada di S&K masing-masing voucher). Lihat semuanya di menu Promo & Voucher di Profil.",
      },
      {
        q: "Bagaimana cara memakai voucher?",
        a: "Buka menu Promo & Voucher di Profil, ketuk vouchernya untuk melihat syarat & ketentuannya, lalu ketuk Pakai untuk mulai memesan.",
      },
      {
        q: "Apakah saya bisa memasukkan kode promo?",
        a: "Bisa — lewat kolom 'Masukkan kode promo' di halaman Promo & Voucher. Saat ini belum ada kode promo yang berlaku, jadi kode yang dimasukkan akan dinyatakan tidak berlaku.",
      },
    ],
  },
  {
    id: "chat",
    label: "Tentang fitur Chat",
    icon: "chat",
    faqs: [
      {
        q: "Bagaimana cara chat dengan driver?",
        a: "Saat perjalanan sedang berjalan, buka detail order di menu Aktivitas — chat dengan driver tersedia di sana.",
      },
      {
        q: "Apakah ada daftar percakapan di menu Chat?",
        a: "Belum. Menu Chat masih segera hadir — daftar percakapan dengan driver akan tampil di sana. Untuk saat ini, chat driver tetap bisa dibuka dari detail order di Aktivitas.",
      },
    ],
  },
  {
    id: "mitra",
    label: "Gabung jadi Mitra Driver",
    icon: "users",
    href: "/driver",
    faqs: [],
  },
  {
    id: "tentang",
    label: "Tentang Tinulung",
    icon: "help",
    faqs: [
      {
        q: "Apa itu Tinulung?",
        a: "Tinulung by Bakulanku adalah layanan ojek online di Karesidenan Madiun: T-Bike (motor), T-Car (mobil), T-Delivere (antar paket), T-Mart (belanja), T-Shop (personal shopper), dan T-Food (segera hadir).",
      },
      {
        q: "Di wilayah mana saja Tinulung beroperasi?",
        a: "Wilayah driver mencakup Karesidenan Madiun: Kota Madiun, Kabupaten Madiun, Magetan, Ngawi, Ponorogo, dan Pacitan. Order penumpang bisa antarkota, bukan hanya dalam kota.",
      },
      {
        q: "Bagaimana cara menghubungi Tinulung?",
        a: "Lewat email cs@bakulanku.web.id. Nomor WhatsApp admin sedang disiapkan dan akan diumumkan.",
      },
      {
        q: "Peta apa yang dipakai website ini?",
        a: "Peta OpenStreetMap — gratis, tanpa kartu dan tanpa API key. Peta di Beranda, Pesan Cepat, dan dashboard memakai OpenStreetMap, dan tombol “Buka Rute di OpenStreetMap” membuka rute berkendara dari titik jemput ke tujuanmu.",
      },
      {
        q: "Di mana saya bisa membaca Ketentuan Layanan Tinulung?",
        a: "Di halaman Ketentuan Layanan — tautannya ada di Profil, bagian Lainnya, pada baris “Ketentuan layanan”.",
      },
    ],
  },
];
