import QuickOrder from "../components/QuickOrder";
import { SERVICES } from "../lib/fares";
export const metadata = { title: "Pesan Cepat — Tinulung" };

// Id layanan yang boleh diterima dari ?service= — sesuai pemetaan ubin
// Beranda (SERVICE_TILES). Nilai lain (mis. "tfood", string kosong,
// atau param tidak dikenal) jatuh ke null: QuickOrder menampilkan semua
// layanan seperti biasa, default Hemat.
const VALID_SERVICES = new Set(["motor", "hemat", "dmotor", "tmart", "tshop"]);
// Id varian persis dari ?svc= (mis. "bike_comfort" dari "Pesan lagi" di
// Aktivitas) — harus ada di SERVICES dan tidak comingSoon; bila tidak
// valid, QuickOrder memakai varian pertama kelompok (atau Hemat).
const VALID_SVC_IDS = new Set(SERVICES.filter((s) => !s.comingSoon).map((s) => s.id));

function parseCoord(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
// Prefill rute "Pesan lagi" (dari Aktivitas): label + koordinat jemput
// & tujuan (?pickup=&pickup_lat=&pickup_lng=&dest=&dest_lat=&dest_lng=).
// Hanya dipakai bila KEEMPAT koordinat valid dan kedua label terisi;
// bila tidak, wizard dibuka kosong seperti biasa (tanpa prefill
// sebagian — rute tanpa koordinat tidak bisa dihitung tarifnya).
// PENGECUALIAN — tujuan saja (dari kolom pencarian Beranda): bila
// hanya tujuan yang lengkap (label + dest_lat + dest_lng valid) dan
// jemput kosong, kembalikan { pickup: null, dest } — QuickOrder
// mengisi kolom tujuan saja dan wizard tetap mulai di langkah 1
// dengan kolom jemput kosong. "Pesan lagi" tidak berubah: rute
// lengkap tetap mengembalikan jemput + tujuan seperti sebelumnya.
function parseRoute(sp) {
  const pickupLat = parseCoord(sp?.pickup_lat);
  const pickupLng = parseCoord(sp?.pickup_lng);
  const destLat = parseCoord(sp?.dest_lat);
  const destLng = parseCoord(sp?.dest_lng);
  const pickup = typeof sp?.pickup === "string" ? sp.pickup.trim() : "";
  const dest = typeof sp?.dest === "string" ? sp.dest.trim() : "";
  if (!dest || destLat == null || destLng == null) return null;
  if (destLat < -90 || destLat > 90) return null;
  if (destLng < -180 || destLng > 180) return null;
  if (!pickup || pickupLat == null || pickupLng == null) {
    return { pickup: null, dest: { label: dest, lat: destLat, lon: destLng } };
  }
  if (pickupLat < -90 || pickupLat > 90) return null;
  if (pickupLng < -180 || pickupLng > 180) return null;
  return {
    pickup: { label: pickup, lat: pickupLat, lon: pickupLng },
    dest: { label: dest, lat: destLat, lon: destLng },
  };
}

export default async function PesanCepat({ searchParams }) {
  const sp = await searchParams;
  const service = sp?.service;
  const initialService = VALID_SERVICES.has(service) ? service : null;
  const svc = sp?.svc;
  const initialSvc = typeof svc === "string" && VALID_SVC_IDS.has(svc) ? svc : null;
  const initialRoute = parseRoute(sp);
  return <QuickOrder initialService={initialService} initialSvc={initialSvc} initialRoute={initialRoute} />;
}
