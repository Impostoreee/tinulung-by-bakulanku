// CSS segmen ini saja (performa 12 Des 2026): sebelumnya semua
// ui-*.css diimpor layout root sehingga setiap rute mengunduh +
// mem-parse CSS semua layar. Urutan impor di bawah sama persis
// urutan lama di root (beranda < aktivitas < profil < wizard <
// auth < trip < fake-order) supaya cascade tidak berubah.
import "../ui-wizard.css";
import "../ui-trip.css"; // pill rute/petunjuk peta OrderMapPanel
import "../ui-searching.css"; // layar mencari driver sesudah order

// Peta layar pertama wizard: preconnect MapLibre CDN + tile
// TomTom sejajar unduhan JS (performa 12 Des 2026).
export default function PesanCepatLayout({ children }) {
  return (
    <>
      <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
      <link rel="preconnect" href="https://api.tomtom.com" crossOrigin="anonymous" />
      {children}
    </>
  );
}
