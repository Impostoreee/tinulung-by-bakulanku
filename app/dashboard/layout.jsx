// CSS segmen /dashboard saja (performa 12 Des 2026): Aktivitas,
// Profil, Trip (menu bawah + ringkasan perjalanan), Dompet, Promo.
// Urutan sama persis urutan lama di root (aktivitas < profil <
// trip) lalu dompet -> promo seperti sebelumnya, supaya cascade
// tidak berubah. Wizard hanya di /dashboard/layanan + alamat dan
// Auth hanya di /dashboard/masuk + daftar (layout subsegmennya).
import "../ui-aktivitas.css";
import "../ui-profil.css";
import "../ui-trip.css";
import "../ui-dompet.css";
import "../ui-promo.css";

export default function DashboardLayout({ children }) {
  return <div className="dash">{children}</div>;
}
