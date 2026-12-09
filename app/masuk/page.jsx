import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { DASHBOARD_URL } from "../lib/fares";
import DashboardAuth from "../components/DashboardAuth";

// Halaman /masuk di website Tinulung langsung mengarah ke login dashboard
// pelanggan. Bila dibuka dari subdomain ordertinulung.bakulanku.web.id,
// tampilkan langsung form login dashboard di sini; bila dari domain lain,
// alihkan ke https://ordertinulung.bakulanku.web.id/masuk.
export default async function Masuk() {
  const host = (await headers()).get("host") || "";
  if (host.startsWith("ordertinulung.")) {
    return <DashboardAuth mode="masuk" />;
  }
  redirect(`${DASHBOARD_URL}/masuk`);
}
