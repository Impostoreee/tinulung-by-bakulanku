import DashboardAuth from "../components/DashboardAuth";

// Halaman /masuk di website Tinulung: form masuk tampil langsung di sini
// (tinulung.bakulanku.web.id/masuk), tanpa redirect ke ordertinulung.
// Setelah masuk berhasil, DashboardAuth mengarahkan ke /beranda.
// ?form=1 (dari tautan "Masuk di sini" di form daftar) membuka
// langsung tahap form, bukan layar sambutan (cacat 10 Des 21:01 WIB).
export default async function Masuk({ searchParams }) {
  const sp = await searchParams;
  const initialStage = sp?.form === "1" ? "form" : "welcome";
  return <DashboardAuth mode="masuk" authBase="" initialStage={initialStage} />;
}
