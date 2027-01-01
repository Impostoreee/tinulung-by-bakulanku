// Gerbang Coming Soon layanan customer (1 Jan 2027, Diioskyy).
// Fokus sementara hanya T-Bike/T-Car: varian berflag comingSoon di
// app/lib/services-public.js (semua T-Delivere, T-Food, T-Mart,
// T-Shop) tidak bisa dibuka lewat rute langsung maupun dipesan
// lewat API order. Satu sumber kebenaran = flag comingSoon itu;
// untuk membuka lagi layanan, hapus flag variannya di
// services-public.js dan gerbang di sini ikut terbuka.
import { SERVICES_PUBLIC } from "./services-public.js";

export const COMING_SOON_SERVICE_IDS = new Set(
  SERVICES_PUBLIC.filter((s) => s.comingSoon).map((s) => s.id),
);

// service_key hasil resolveServiceKey termasuk varian Coming Soon?
export function isComingSoonServiceKey(serviceKey) {
  return COMING_SOON_SERVICE_IDS.has(String(serviceKey ?? ""));
}

// Nama layanan tampil untuk service_key (mis. dpickup -> T-Delivere).
export function comingSoonServiceName(serviceKey) {
  return SERVICES_PUBLIC.find((s) => s.id === serviceKey)?.name ?? null;
}

// Seluruh varian nama layanan ini Coming Soon? Dipakai gerbang
// layout segmen /t-delivere dan /t-food: segmen tertutup selama
// semua variannya comingSoon, terbuka lagi begitu ada varian aktif.
export function isServiceNameComingSoon(name) {
  const variants = SERVICES_PUBLIC.filter((s) => s.name === name);
  return variants.length > 0 && variants.every((s) => s.comingSoon);
}

// Kelompok ubin /pesan-cepat yang tertutup -> nama layanan tampil.
// Kelompok motor (T-Bike) dan hemat (T-Car) sengaja tidak ada di sini.
export const PESAN_CEPAT_COMING_SOON_GROUPS = {
  dmotor: "T-Delivere",
  tmart: "T-Mart",
  tshop: "T-Shop",
  tfood: "T-Food",
};

// /pesan-cepat?service=...&svc=... menunjuk layanan Coming Soon?
// Kembalikan nama layanan tampilnya, atau null bila wizard boleh
// dibuka (T-Bike/T-Car, tanpa param, atau param tidak dikenal —
// perilaku lama: QuickOrder menampilkan layanan aktif seperti biasa).
export function pesanCepatComingSoonName(searchParams) {
  const svc = typeof searchParams?.svc === "string" ? searchParams.svc : null;
  if (svc && isComingSoonServiceKey(svc)) return comingSoonServiceName(svc);
  const service =
    typeof searchParams?.service === "string" ? searchParams.service : null;
  if (service && PESAN_CEPAT_COMING_SOON_GROUPS[service]) {
    return PESAN_CEPAT_COMING_SOON_GROUPS[service];
  }
  return null;
}
