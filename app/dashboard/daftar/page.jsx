import DashboardAuth from "../../components/DashboardAuth";

// ?form=1 (dari tautan "Daftar di sini" di form masuk) membuka
// langsung tahap form, bukan layar sambutan (cacat 10 Des 21:01 WIB).
// ?stage=phone (tombol outline sambutan mode seberang) membuka
// langsung layar "Masukkan nomor HP" — pola sama /masuk & /daftar.
export default async function DashboardDaftar({ searchParams }) {
  const sp = await searchParams;
  const initialStage =
    sp?.form === "1" ? "form" : sp?.stage === "phone" ? "phone" : "welcome";
  return <DashboardAuth mode="daftar" initialStage={initialStage} />;
}
