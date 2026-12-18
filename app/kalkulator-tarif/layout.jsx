// CSS segmen ini saja (performa 12 Des 2026): sebelumnya semua
// ui-*.css diimpor layout root sehingga setiap rute mengunduh +
// mem-parse CSS semua layar. Urutan impor di bawah sama persis
// urutan lama di root (beranda < aktivitas < profil < wizard <
// auth < trip < fake-order) supaya cascade tidak berubah.
import "../ui-wizard.css";
import "../ui-trip.css";
import "../ui-profil.css"; // Rebuild monokrom: dasar halaman publik (18 Des 2026).

export default function KalkulatorTarifLayout({ children }) {
  return children;
}
