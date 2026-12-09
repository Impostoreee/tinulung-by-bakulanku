import { headers } from "next/headers";
import { redirect } from "next/navigation";

// Root: di subdomain ordertinulung.bakulanku.web.id langsung ke dashboard
// pelanggan; di domain lain tetap ke /beranda.
export default async function Home() {
  const host = (await headers()).get("host") || "";
  if (host.startsWith("ordertinulung.")) redirect("/dashboard");
  redirect("/beranda");
}
