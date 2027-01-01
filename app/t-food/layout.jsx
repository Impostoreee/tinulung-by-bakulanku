// CSS T-Food hanya untuk segmen /t-food (performa 12 Des 2026):
// sebelumnya diimpor root layout sehingga portal driver ikut
// mengunduh + mem-parse CSS semua portal.
import "../ui-tfood.css";
import "../ui-tfood-shop.css";
import "../ui-tfood-pages.css";
import "../ui-searching.css"; // layar mencari driver sesudah order
import ComingSoonService from "../components/ComingSoonService";
import { isServiceNameComingSoon } from "../lib/tinulung-coming-soon";

export default function TFoodLayout({ children }) {
  // Gerbang Coming Soon (1 Jan 2027, Diioskyy): selama T-Food
  // berflag comingSoon, rute langsung /t-food/** (termasuk
  // merchant, keranjang, promo, riwayat, terdekat, koleksi)
  // menampilkan halaman Coming Soon, bukan UI order.
  // Page/komponen di bawahnya tidak dihapus; membuka lagi cukup
  // menghapus flag comingSoon di services-public.js.
  if (isServiceNameComingSoon("T-Food")) {
    return <ComingSoonService serviceName="T-Food" />;
  }
  return children;
}

// Rebuild monokrom (18 Des 2026): header polos putih/hitam, jadi
// TIDAK ada viewport segmen — bar browser mengikuti tema customer
// dari root layout (#ffffff terang / #0a0a0a malam).
