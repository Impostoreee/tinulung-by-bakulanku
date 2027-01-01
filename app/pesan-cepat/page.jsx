import QuickOrder from "../components/QuickOrder";
import ComingSoonService from "../components/ComingSoonService";
import { SERVICES_PUBLIC as SERVICES } from "../lib/services-public";
import { pesanCepatComingSoonName } from "../lib/tinulung-coming-soon";
import { findPromo } from "../lib/promos";
export const metadata = { title: "Pesan Cepat — Tinulung" };

// Id layanan yang boleh diterima dari ?service= — sesuai pemetaan ubin
// Beranda (SERVICE_TILES) dan kelompok ubin QuickOrder (TILE_GROUPS,
// termasuk "tfood" sejak T-Food live). Nilai lain (mis. string kosong
// atau param tidak dikenal) jatuh ke null: QuickOrder menampilkan semua
// layanan seperti biasa, default Hemat.
const VALID_SERVICES = new Set(["motor", "hemat", "dmotor", "tmart", "tshop", "tfood"]);
// Id varian persis dari ?svc= (mis. "bike_comfort" dari "Pesan lagi" di
// Aktivitas) — harus ada di SERVICES dan tidak comingSoon; bila tidak
// valid, QuickOrder memakai varian pertama kelompok (atau Hemat).
const VALID_SVC_IDS = new Set(SERVICES.filter((s) => !s.comingSoon && !s.tierOnly).map((s) => s.id));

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

// Prefill pemberhentian "Pesan lagi" (?stop_0=&stop_0_lat=&stop_0_lng=,
// sampai stop_4): maks 5, hanya yang label + koordinatnya valid.
// Stop tidak lengkap dilewati diam-diam (wizard tetap dibuka dengan
// rute + stop yang valid saja).
function parseStops(sp) {
  const out = [];
  for (let i = 0; i < 5; i++) {
    const label = typeof sp?.[`stop_${i}`] === "string" ? sp[`stop_${i}`].trim() : "";
    const lat = parseCoord(sp?.[`stop_${i}_lat`]);
    const lng = parseCoord(sp?.[`stop_${i}_lng`]);
    if (!label || lat == null || lng == null) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    out.push({ label, lat, lon: lng });
  }
  return out;
}

export default async function PesanCepat({ searchParams }) {
  const sp = await searchParams;
  // Gerbang Coming Soon (1 Jan 2027, Diioskyy): ?service=dmotor|
  // tmart|tshop|tfood atau ?svc= varian Coming Soon menampilkan
  // halaman Coming Soon, bukan wizard layanan itu. ?service=motor|
  // hemat dan svc T-Bike/T-Car tetap membuka wizard seperti biasa.
  const comingSoonName = pesanCepatComingSoonName(sp);
  if (comingSoonName) return <ComingSoonService serviceName={comingSoonName} />;
  const service = sp?.service;
  const initialService = VALID_SERVICES.has(service) ? service : null;
  const svc = sp?.svc;
  const initialSvc = typeof svc === "string" && VALID_SVC_IDS.has(svc) ? svc : null;
  // Voucher terpilih dari halaman Promo (?promo=diskon-5000 /
  // diskon-50-pengguna-baru) — harus ada di PROMOS; bila tidak valid,
  // QuickOrder membuka wizard tanpa voucher. Kelayakan akhir
  // (layanan berlaku / pengguna baru / batas pemakaian) dicek server
  // saat order dibuat; voucher yang tidak cocok dengan layanan awal
  // dilepas otomatis dengan pesan wajar.
  const promo = sp?.promo;
  const initialPromo = typeof promo === "string" && findPromo(promo) ? promo : null;
  const initialRoute = parseRoute(sp);
  const initialStops = parseStops(sp);
  return <QuickOrder initialService={initialService} initialSvc={initialSvc} initialRoute={initialRoute} initialStops={initialStops} initialPromo={initialPromo} />;
}
