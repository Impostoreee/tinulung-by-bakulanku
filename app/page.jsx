import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import DashboardAuth from "./components/DashboardAuth";
import "./ui-auth.css"; // Layar sambutan DashboardAuth (performa 12 Des 2026: CSS auth per segmen).

// Halaman awal Tinulung (keputusan Andrea 11 Des 2026 22:23 WIB):
// menekan link tinulung.web.id diarahkan ke halaman awal/sambutan
// dulu — sama seperti driver.tinulung.web.id dan
// merchant.tinulung.web.id — BUKAN langsung melompat ke halaman
// masuk. Form masuk/daftar baru tampil setelah tombolnya diklik
// di layar sambutan. Yang sudah punya sesi langsung ke /beranda.
// Subdomain ordertinulung tetap langsung ke dashboard pelanggan.
export default async function Home() {
  const host = (await headers()).get("host") || "";
  if (host.startsWith("ordertinulung.")) redirect("/dashboard");
  const jar = await cookies();
  const session = jar.get("tinulung_session")?.value || "";
  const refresh = jar.get("tinulung_refresh")?.value || "";
  const tokenRe = /^[A-Za-z0-9_-]{43}$/;
  if (tokenRe.test(session) || tokenRe.test(refresh)) redirect("/beranda");
  return <DashboardAuth mode="masuk" authBase="" initialStage="welcome" />;
}
