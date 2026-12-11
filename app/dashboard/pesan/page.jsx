// Form pesan dashboard lama DIHAPUS (Paket A #1, 11 Des 2026): form itu
// membuat order palsu lokal (localStorage + potong saldo lokal) tanpa
// memanggil API order. Pemesanan asli hanya lewat wizard /pesan-cepat —
// halaman ini dialihkan ke sana supaya tautan lama tidak 404 dan tidak
// ada lagi jalur order lokal yang mengklaim berhasil.
// ?service=<id varian> (mis. dari ubin /dashboard lama) dibawa sebagai
// kelompok ubin wizard + varian persis (?service=<kelompok>&svc=<id>,
// pola yang sama dengan "Pesan lagi" di Aktivitas). Nilai tidak dikenal
// atau tanpa param: wizard dibuka biasa.
import { redirect } from "next/navigation";
import { SERVICES_PUBLIC as SERVICES } from "../../lib/services-public";

// Id varian -> kelompok ubin wizard (sama seperti TILE_GROUPS QuickOrder).
const TILE_GROUP = {
  motor: "motor", bike_comfort: "motor",
  hemat: "hemat", xl: "hemat",
  dmotor: "dmotor", dmobil: "dmotor", dhemat: "dmotor",
  dpickup: "dmotor", dbox: "dmotor", dvan: "dmotor",
  dcde: "dmotor", dcdd: "dmotor", dfuso: "dmotor",
  tmart: "tmart", tshop: "tshop", tfood: "tfood",
};

export default async function DashboardPesanRedirect({ searchParams }) {
  const sp = await searchParams;
  const service = typeof sp?.service === "string" ? sp.service : null;
  if (service && TILE_GROUP[service] && SERVICES.some((s) => s.id === service)) {
    redirect(`/pesan-cepat?service=${TILE_GROUP[service]}&svc=${service}`);
  }
  redirect("/pesan-cepat");
}
