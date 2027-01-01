// CSS T-Delivere hanya untuk segmen /t-delivere (performa
// 12 Des 2026) — lihat catatan app/t-food/layout.jsx.
import "../ui-tdelivere.css";
import "../ui-tdelivere-detail.css";
import "../ui-tdelivere-summary.css";
import "../ui-searching.css"; // layar mencari driver sesudah order
import ComingSoonService from "../components/ComingSoonService";
import { isServiceNameComingSoon } from "../lib/tinulung-coming-soon";

export default function TDelivereLayout({ children }) {
  // Gerbang Coming Soon (1 Jan 2027, Diioskyy): selama semua
  // varian T-Delivere berflag comingSoon, rute langsung
  // /t-delivere/** menampilkan halaman Coming Soon, bukan UI
  // order. Page/komponen di bawahnya tidak dihapus; membuka lagi
  // cukup menghapus flag comingSoon di services-public.js.
  if (isServiceNameComingSoon("T-Delivere")) {
    return <ComingSoonService serviceName="T-Delivere" />;
  }
  // Peta layar pertama: preconnect MapLibre CDN + tile TomTom
  // sejajar unduhan JS (performa 12 Des 2026).
  return (
    <>
      <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
      <link rel="preconnect" href="https://api.tomtom.com" crossOrigin="anonymous" />
      {children}
    </>
  );
}

// Rebuild monokrom (18 Des 2026): header polos putih/hitam, jadi
// TIDAK ada viewport segmen — bar browser mengikuti tema customer
// dari root layout (#ffffff terang / #0a0a0a malam).
