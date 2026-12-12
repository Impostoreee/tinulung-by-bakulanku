// CSS T-Food hanya untuk segmen /t-food (performa 12 Des 2026):
// sebelumnya diimpor root layout sehingga portal driver ikut
// mengunduh + mem-parse CSS semua portal.
import "../ui-tfood.css";
import "../ui-tfood-shop.css";
import "../ui-tfood-pages.css";

export default function TFoodLayout({ children }) {
  return children;
}
