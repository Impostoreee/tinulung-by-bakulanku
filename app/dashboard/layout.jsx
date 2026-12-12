// CSS Dompet + Promo pelanggan hanya untuk segmen /dashboard
// (performa 12 Des 2026); urutan dompet -> promo dipertahankan
// supaya promo menang cascade atas .pr-*/.prx-* lama.
import "../ui-dompet.css";
import "../ui-promo.css";

export default function DashboardLayout({ children }) {
  return <div className="dash">{children}</div>;
}
