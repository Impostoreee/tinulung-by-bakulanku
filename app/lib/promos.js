// Dua voucher ASLI Tinulung (Andrea, 10 Des 2026 18:46 WIB) —
// data konstanta di kode, BUKAN tabel DB (tidak ada migrasi untuk
// definisi vouchernya). Pemakaian voucher DICATAT di tabel
// tinulung_promo_redemptions (migrasi 016) dan DITERAPKAN server
// saat order dibuat (POST /api/tinulung/orders + promo_id;
// validasi di POST /api/tinulung/promos/validate — lihat
// app/lib/tinulung-promos.js). Voucher dipakai lewat tombol
// "Pakai" (bukan lewat kode promo — halaman kode promo tetap
// belum punya kode yang berlaku).
//
// ASUMSI yang perlu dikoreksi Andrea bila salah:
// - Voucher 1 berlaku satu kali per pelanggan per hari.
// - Voucher 2 berlaku untuk layanan di daftar services-nya
//   (T-Bike, T-Car, T-Delivere, T-Mart, T-Shop). T-Food sudah
//   live (11 Des 2026) tetapi belum termasuk daftar itu — label
//   voucher menyebut layanan yang termasuk apa adanya (bukan
//   "Semua layanan"); cakupan TIDAK diubah.
// - "Pengguna baru" = pelanggan yang belum pernah menyelesaikan
//   satu pun order.
// - Minimal order (Andrea, 10 Des 2026 19:16 & 19:17 WIB):
//   voucher 1 (Rp5.000) hanya bila total tarif minimal Rp15.000;
//   voucher 2 (50%) hanya bila total tarif minimal Rp17.000.
//   Aturan lama voucher 1 ("tidak berlaku bila total tarif kurang
//   dari Rp5.000 — diskon maksimal sebesar tarif") DIHAPUS.
// - Tidak ada tanggal berakhir yang ditetapkan — masa berlaku
//   ditulis "Berlaku selama promo berjalan".
//
// "Rp7.000" (maksimum potongan voucher 2) SENGAJA hanya ada di
// daftar terms voucher 2 — JANGAN pernah menampilkannya di
// banner/kartu voucher sebagai label "maks Rp7.000" (perintah
// Andrea). Potongan yang TERHITUNG di checkout (harga dicoret ->
// harga setelah diskon) tentu terlihat sebagai selisih harga —
// itu inti fitur penerapan voucher — tapi angka "maks Rp7.000"
// tidak pernah dicetak sebagai teks di mana pun.

export const PROMOS = [
  {
    id: "diskon-5000",
    title: "Diskon Rp5.000",
    // Teks Inggris (i18n dashboard, 10 Des 2026): title_en/desc_en/
    // terms_en sejajar dengan title/terms Indonesia; field Indonesia
    // TIDAK diubah. Agen beranda memakai field ini di wizard
    // (fallback ?? ke teks Indonesia bila kosong).
    title_en: "Rp5,000 Discount",
    desc_en: "Rp5,000 off one T-Bike or T-Car trip.",
    terms_en: [
      "Rp5,000 off one T-Bike or T-Car trip.",
      "Valid when the total fare is at least Rp15,000.",
      "Valid once per customer per day.",
      "Cannot be combined with other vouchers.",
    ],
    // Teks yang tampil di banner kartu voucher.
    bannerTitle: "Diskon Rp5.000",
    bannerTitle_en: "Rp5,000 Discount",
    // Label kecil di banner (null = tidak ada).
    badge: null,
    badge_en: null,
    // Layanan yang berlaku — dipakai chip filter (label "T-Bike" /
    // "T-Car") dan S&K.
    services: ["T-Bike", "T-Car"],
    serviceLabel: "T-Bike & T-Car",
    serviceLabel_en: "T-Bike & T-Car",
    // Total tarif minimal supaya voucher bisa dipakai (Andrea,
    // 10 Des 2026 19:16 WIB).
    minOrder: 15000,
    validity: "Berlaku selama promo berjalan",
    validity_en: "Valid while the promotion runs",
    // S&K lengkap — hanya tampil di detail voucher (bottom sheet).
    terms: [
      "Diskon Rp5.000 untuk satu perjalanan T-Bike atau T-Car.",
      "Berlaku bila total tarif minimal Rp15.000.",
      "Berlaku satu kali per pelanggan per hari.",
      "Tidak bisa digabung dengan voucher lain.",
    ],
  },
  {
    id: "diskon-50-pengguna-baru",
    title: "Diskon 50%",
    // Teks Inggris (i18n dashboard, 10 Des 2026) — lihat catatan di
    // voucher pertama. "Maks Rp7.000" tetap HANYA ada di terms/terms_en
    // (S&K detail), tidak pernah di banner/kartu.
    title_en: "50% Discount",
    desc_en: "50% off your total fare on T-Bike, T-Car, T-Delivere, T-Mart, or T-Shop, for new users. Not valid for T-Food.",
    terms_en: [
      "50% off the total fare, maximum discount Rp7,000.",
      "Valid for T-Bike, T-Car, T-Delivere, T-Mart, and T-Shop. Not valid for T-Food.",
      "Valid when the total fare is at least Rp17,000.",
      "For new users only — customers who have never completed an order.",
      "Valid once per customer.",
      "Cannot be combined with other vouchers.",
    ],
    bannerTitle: "Diskon 50%",
    bannerTitle_en: "50% Discount",
    badge: "Pengguna baru",
    badge_en: "New users",
    services: ["T-Bike", "T-Car", "T-Delivere", "T-Mart", "T-Shop"],
    serviceLabel: "T-Bike, T-Car, T-Delivere, T-Mart & T-Shop",
    serviceLabel_en: "T-Bike, T-Car, T-Delivere, T-Mart & T-Shop",
    // Total tarif minimal supaya voucher bisa dipakai (Andrea,
    // 10 Des 2026 19:17 WIB).
    minOrder: 17000,
    validity: "Berlaku selama promo berjalan",
    validity_en: "Valid while the promotion runs",
    terms: [
      "Diskon 50% dari total tarif, maksimum potongan Rp7.000.",
      "Berlaku untuk T-Bike, T-Car, T-Delivere, T-Mart, dan T-Shop. Tidak berlaku untuk T-Food.",
      "Berlaku bila total tarif minimal Rp17.000.",
      "Khusus pengguna baru — pelanggan yang belum pernah menyelesaikan satu pun order.",
      "Berlaku satu kali per pelanggan.",
      "Tidak bisa digabung dengan voucher lain.",
    ],
  },
];

// ---- Helper murni (dipakai klien DAN server — tanpa import DB) ----

// service_key (app/lib/fares.js / tinulung-fare.js) -> label layanan
// yang dipakai voucher di atas.
export const SERVICE_KEY_TO_LABEL = {
  motor: "T-Bike",
  motor_hemat: "T-Bike",
  bike_comfort: "T-Bike",
  hemat: "T-Car",
  car_hemat: "T-Car",
  xl: "T-Car",
  dmotor: "T-Delivere",
  dmobil: "T-Delivere",
  dhemat: "T-Delivere",
  // Enam varian T-Delivere besar — label sama "T-Delivere" supaya
  // voucher yang berlaku untuk T-Delivere juga berlaku di sini,
  // konsisten klien + server (keduanya memakai peta ini lewat
  // promoAppliesToService; server: tinulung-promos.js).
  dpickup: "T-Delivere",
  dbox: "T-Delivere",
  dvan: "T-Delivere",
  dcde: "T-Delivere",
  dcdd: "T-Delivere",
  dfuso: "T-Delivere",
  tmart: "T-Mart",
  tshop: "T-Shop",
  tfood: "T-Food",
};

export function findPromo(promoId) {
  const id = String(promoId ?? "").trim();
  if (!id) return null;
  return PROMOS.find((p) => p.id === id) || null;
}

// Apakah voucher berlaku untuk layanan ini (hanya soal layanan —
// syarat pengguna baru / batas pemakaian dicek server).
export function promoAppliesToService(promo, serviceKey) {
  if (!promo) return false;
  const label = SERVICE_KEY_TO_LABEL[serviceKey];
  if (!label) return false;
  return promo.services.includes(label);
}

// Apakah total tarif memenuhi syarat minimal order voucher ini
// (Andrea, 10 Des 2026 19:16 & 19:17 WIB: Rp5.000 -> min Rp15.000;
// 50% -> min Rp17.000). Dipakai klien (tampilan) dan server
// (penegakan) — server selalu menghitung ulang dari tarif DB.
export function promoMeetsMinOrder(promo, totalFare) {
  if (!promo) return false;
  const total = Math.max(0, Math.round(Number(totalFare) || 0));
  return total >= (promo.minOrder || 0);
}

// Hitung potongan dari total tarif (angka server yang dihitung ulang
// dari tarif DB — JANGAN percaya angka dari klien). Aturan:
//   * diskon-5000: Rp5.000, dibatasi maksimal sebesar tarif
//     (jaring pengaman — tarif di bawah Rp15.000 sudah ditolak
//     syarat minimal order, jadi kasus ini tidak terjadi lewat
//     alur normal; tarif Rp4.000 -> diskon Rp4.000, total Rp0).
//   * diskon-50-pengguna-baru: 50% dari tarif, dibatasi maks Rp7.000
//     (tarif Rp16.250 -> 50% = Rp8.125 -> dibatasi Rp7.000).
//   * Tarif di bawah minimal order -> diskon 0 (voucher tidak
//     berlaku), totalAfter = total.
// Mengembalikan { discount, totalAfter } (keduanya integer >= 0).
export function calculateDiscount(promo, totalFare) {
  const total = Math.max(0, Math.round(Number(totalFare) || 0));
  if (!promo || total <= 0) return { discount: 0, totalAfter: total };
  if (!promoMeetsMinOrder(promo, total)) {
    return { discount: 0, totalAfter: total };
  }
  let discount = 0;
  if (promo.id === "diskon-5000") {
    discount = Math.min(5000, total);
  } else if (promo.id === "diskon-50-pengguna-baru") {
    discount = Math.min(Math.round(total * 0.5), 7000);
  }
  return { discount, totalAfter: Math.max(0, total - discount) };
}

// Alasan singkat voucher tidak berlaku untuk layanan terpilih —
// tampil di seksi "Gak tersedia sekarang" pada sheet voucher.
// totalFare opsional: bila diisi dan layanan berlaku tapi tarif di
// bawah minimal order, alasannya minimal order.
export function promoUnavailableReason(promo, serviceKey, totalFare) {
  const label = SERVICE_KEY_TO_LABEL[serviceKey];
  if (!label) return "Layanan ini belum bisa dipesan.";
  if (!promo.services.includes(label)) {
    return `Hanya berlaku untuk ${promo.serviceLabel}.`;
  }
  if (totalFare != null && !promoMeetsMinOrder(promo, totalFare)) {
    return `Minimal order Rp${(promo.minOrder || 0).toLocaleString("id-ID")}.`;
  }
  return null;
}
