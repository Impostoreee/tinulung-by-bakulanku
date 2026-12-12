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

// Header gradasi biru di kedua tema: bar browser #274BA7 sejak
// render pertama, menyatu dengan header (Andrea 19:54 WIB).
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#274BA7",
};
