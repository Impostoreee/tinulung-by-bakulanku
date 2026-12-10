import DashboardAuth from "../../components/DashboardAuth";

// ?form=1 (dari tautan "Daftar di sini" di form masuk) membuka
// langsung tahap form, bukan layar sambutan (cacat 10 Des 21:01 WIB).
export default async function DashboardDaftar({ searchParams }) {
  const sp = await searchParams;
  const initialStage = sp?.form === "1" ? "form" : "welcome";
  return <DashboardAuth mode="daftar" initialStage={initialStage} />;
}
