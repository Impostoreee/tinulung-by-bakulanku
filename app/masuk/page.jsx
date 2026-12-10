import DashboardAuth from "../components/DashboardAuth";

// Halaman /masuk di website Tinulung: form masuk tampil langsung di sini
// (tinulung.bakulanku.web.id/masuk), tanpa redirect ke ordertinulung.
// Setelah masuk berhasil, DashboardAuth mengarahkan ke Beranda dashboard
// di aplikasi yang sama (/dashboard).
export default function Masuk() {
  return <DashboardAuth mode="masuk" authBase="" />;
}
