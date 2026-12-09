import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { DASHBOARD_URL } from "../lib/fares";
import DashboardAuth from "../components/DashboardAuth";

// Halaman /daftar di website Tinulung langsung mengarah ke daftar dashboard
// pelanggan. Bila dibuka dari subdomain ordertinulung.bakulanku.web.id,
// tampilkan langsung form daftar dashboard di sini; bila dari domain lain,
// alihkan ke https://ordertinulung.bakulanku.web.id/daftar.
export default async function Daftar() {
  const host = (await headers()).get("host") || "";
  if (host.startsWith("ordertinulung.")) {
    return <DashboardAuth mode="daftar" />;
  }
  redirect(`${DASHBOARD_URL}/daftar`);
}
