// CSS segmen ini saja (performa 12 Des 2026): sebelumnya semua
// ui-*.css diimpor layout root sehingga setiap rute mengunduh +
// mem-parse CSS semua layar. Urutan impor di bawah sama persis
// urutan lama di root (beranda < aktivitas < profil < wizard <
// auth < trip < fake-order) supaya cascade tidak berubah.
import "../../ui-beranda.css"; // ubin hb-grid/hb-tile dipakai halaman ini
import "../../ui-wizard.css";

export default function DashboardLayananLayout({ children }) {
  return children;
}
