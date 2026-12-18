// CSS segmen ini saja (performa 12 Des 2026): sebelumnya semua
// ui-*.css diimpor layout root sehingga setiap rute mengunduh +
// mem-parse CSS semua layar. Urutan impor di bawah sama persis
// urutan lama di root (beranda < aktivitas < profil < wizard <
// auth < trip < fake-order) supaya cascade tidak berubah.
import "../ui-beranda.css";
import "../ui-trip.css";

export default function BerandaLayout({ children }) {
  return children;
}

// Rebuild monokrom (18 Des 2026): header Beranda putih/hitam
// menyatu latar. themeColor TIDAK dideklarasikan di viewport:
// meta theme-color dikelola skrip inline root + ThemeProvider
// (lihat app/layout.jsx — meta kelolaan React yang diubah dari
// luar membuat soft-navigation crash di tema malam).
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};
