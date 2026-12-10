import DashboardAuth from "../components/DashboardAuth";

// Halaman /daftar di website Tinulung: form daftar tampil langsung di sini
// (tinulung.bakulanku.web.id/daftar), tanpa redirect ke ordertinulung.
// Setelah daftar berhasil, DashboardAuth mengarahkan ke Beranda dashboard
// di aplikasi yang sama (/dashboard).
export default function Daftar() {
  return <DashboardAuth mode="daftar" authBase="" />;
}
