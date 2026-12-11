import BerandaHome from "../components/BerandaHome";

export const metadata = { title: "Beranda | Tinulung" };

// Beranda sama persis pratinjau aplikasi (Andrea 11 Des 2026
// 18:13 WIB: "migrasi semuanya tampilannya sama seperti ini
// 100%"): header gradasi + pill pencarian, kartu Saldo
// tumpang tindih, grid layanan pastel, bar Poin Tinulung,
// Akses Cepat, banner promo voucher asli, Jelajahi T-Food
// bersyarat — semua di BerandaHome (client component).
// Bagian statis lama di bawahnya (Cara Pesan 4 langkah, band
// statistik, Kenapa Tinulung) DIHAPUS dari Beranda agar urutan
// layar sama pratinjau; isinya tetap terjangkau lewat
// /cara-pesan dan bagian Informasi di Profil. Kunci i18n
// home.step*/stat*/why* dibiarkan (masih mungkin dipakai
// halaman info).
export default function Beranda() {
  return <BerandaHome />;
}
