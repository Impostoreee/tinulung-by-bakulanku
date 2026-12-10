// Dua voucher ASLI Tinulung (Andrea, 10 Des 2026 18:46 WIB) —
// data konstanta di kode, BUKAN tabel DB (tidak ada migrasi untuk
// ini). Voucher dipakai lewat tombol "Pakai" (bukan lewat kode
// promo — halaman kode promo tetap belum punya kode yang berlaku).
//
// PENTING — PENERAPAN DISKON OTOMATIS DI CHECKOUT BELUM DIBANGUN:
// voucher saat ini hanya TAMPIL beserta S&K-nya; potongan harga
// belum otomatis terhitung saat memesan. Itu langkah lanjutan yang
// masih dibutuhkan (butuh keputusan + pengerjaan terpisah).
//
// ASUMSI yang perlu dikoreksi Andrea bila salah:
// - Voucher 1 berlaku satu kali per pelanggan per hari.
// - Voucher 2 berlaku untuk semua layanan yang bisa dipesan
//   (T-Bike, T-Car, T-Delivere, T-Mart, T-Shop; T-Food tidak,
//   masih "Segera").
// - "Pengguna baru" = pelanggan yang belum pernah menyelesaikan
//   satu pun order.
// - Tidak ada tanggal berakhir yang ditetapkan — masa berlaku
//   ditulis "Berlaku selama promo berjalan".
//
// "Rp7.000" (maksimum potongan voucher 2) SENGAJA hanya ada di
// daftar terms voucher 2 — JANGAN pernah menampilkannya di
// banner/kartu voucher (perintah Andrea). Kartu hanya memakai
// bannerTitle + badge + serviceLabel + validity.

export const PROMOS = [
  {
    id: "diskon-5000",
    title: "Diskon Rp5.000",
    // Teks yang tampil di banner kartu voucher.
    bannerTitle: "Diskon Rp5.000",
    // Label kecil di banner (null = tidak ada).
    badge: null,
    // Layanan yang berlaku — dipakai chip filter (label "T-Bike" /
    // "T-Car") dan S&K.
    services: ["T-Bike", "T-Car"],
    serviceLabel: "T-Bike & T-Car",
    validity: "Berlaku selama promo berjalan",
    // S&K lengkap — hanya tampil di detail voucher (bottom sheet).
    terms: [
      "Diskon Rp5.000 untuk satu perjalanan T-Bike atau T-Car.",
      "Berlaku satu kali per pelanggan per hari.",
      "Tidak bisa digabung dengan voucher lain.",
      "Tidak berlaku bila total tarif kurang dari Rp5.000 — diskon maksimal sebesar tarif.",
    ],
  },
  {
    id: "diskon-50-pengguna-baru",
    title: "Diskon 50%",
    bannerTitle: "Diskon 50%",
    badge: "Pengguna baru",
    services: ["T-Bike", "T-Car", "T-Delivere", "T-Mart", "T-Shop"],
    serviceLabel: "Semua layanan",
    validity: "Berlaku selama promo berjalan",
    terms: [
      "Diskon 50% dari total tarif, maksimum potongan Rp7.000.",
      "Khusus pengguna baru — pelanggan yang belum pernah menyelesaikan satu pun order.",
      "Berlaku satu kali per pelanggan.",
      "Tidak bisa digabung dengan voucher lain.",
    ],
  },
];
