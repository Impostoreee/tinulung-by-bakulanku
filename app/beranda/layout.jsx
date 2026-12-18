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
// menyatu latar; bar browser awal putih, tema malam diatur
// theme-color.js (customerDark #0a0a0a).
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};
