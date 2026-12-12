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

// Header gradasi biru di kedua tema: bar browser #274BA7 sejak
// render pertama, menyatu dengan header (Andrea 19:54 WIB).
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#274BA7",
};
