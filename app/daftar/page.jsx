import DashboardAuth from "../components/DashboardAuth";

// Halaman /daftar di website Tinulung: form daftar tampil langsung di sini
// (tinulung.bakulanku.web.id/daftar), tanpa redirect ke ordertinulung.
// Setelah daftar berhasil, DashboardAuth mengarahkan ke /beranda.
// ?form=1 (dari tautan "Daftar di sini" di form masuk) membuka
// langsung tahap form, bukan layar sambutan (cacat 10 Des 21:01 WIB).
export default async function Daftar({ searchParams }) {
  const sp = await searchParams;
  const initialStage = sp?.form === "1" ? "form" : "welcome";
  return <DashboardAuth mode="daftar" authBase="" initialStage={initialStage} />;
}
