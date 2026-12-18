// CSS T-Food hanya untuk segmen /t-food (performa 12 Des 2026):
// sebelumnya diimpor root layout sehingga portal driver ikut
// mengunduh + mem-parse CSS semua portal.
import "../ui-tfood.css";
import "../ui-tfood-shop.css";
import "../ui-tfood-pages.css";
import "../ui-searching.css"; // layar mencari driver sesudah order

export default function TFoodLayout({ children }) {
  return children;
}

// Rebuild monokrom (18 Des 2026): header polos putih/hitam, jadi
// TIDAK ada viewport segmen — bar browser mengikuti tema customer
// dari root layout (#ffffff terang / #0a0a0a malam).
