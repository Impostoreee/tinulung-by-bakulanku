// Klien data + hitungan tampilan Beranda T-Food (Paket A,
// 11 Des 2026). Sumber data ASLI: GET /food/merchants lewat
// apiFetch (publik: hanya APPROVED + aktif + checklist lengkap +
// sedang buka efektif; menu publik aktif + tersedia; promos =
// promo mandiri warung yang sedang berlaku; rating_avg/rating_count
// dari ulasan asli). Tidak ada warung/menu contoh di file ini —
// daftar kosong berarti keadaan kosong jujur di UI.
//
// Ongkir + menit di kartu adalah ESTIMASI garis lurus (haversine)
// dari koordinat warung ke lokasi antar pelanggan, hanya bila
// keduanya ada. Rumus tarif T-Food yang sama dengan tarif resmi
// (dasar + per km bertingkat) dipakai internal di sini dan TIDAK
// pernah ditampilkan sebagai rumus/per km ke pelanggan — hanya
// nominal estimasi. Ongkir final tetap dihitung server saat pesan.
import { apiFetch } from "./tinulung-api";
import { readPrecisePickup } from "./tomtom";
import {
  jakartaHariMenit,
  parseJamOperasional,
} from "./tinulung-merchant-hours";

export const TFOOD_DESTINATION_KEY = "tinulung-tfood-destination";
export const TFOOD_DESTINATION_EVENT = "tinulung-tfood-destination-changed";

// Kategori kuliner Beranda (pola pratinjau): saringan dicocokkan ke
// kategori + nama menu ASLI (dan nama warung), bukan data karangan.
// Kategori tanpa warung cocok = keadaan kosong jujur di UI.
export const TFOOD_CATEGORIES = [
  { id: "jajanan", keywords: ["jajanan", "snack", "camilan", "gorengan", "keripik", "cireng", "cilok", "seblak"] },
  { id: "nasi-goreng", keywords: ["nasi goreng", "nasgor"] },
  { id: "cepat-saji", keywords: ["cepat saji", "fast food", "burger", "fried chicken", "ayam goreng tepung", "pizza", "kentang goreng", "french fries"] },
  { id: "minuman", keywords: ["minuman", "es teh", "es kopi", "kopi", "teh", "jus", "boba", "soda", "milkshake", "smoothie", "wedang"] },
  { id: "korea", keywords: ["korea", "korean", "ramyeon", "tteokbokki", "topokki", "kimchi", "bibimbap", "bulgogi", "kimbap", "corndog"] },
  { id: "aneka-nasi", keywords: ["aneka nasi", "nasi", "rice bowl", "ricebowl", "nasi campur", "nasi ayam", "nasi padang", "nasi uduk", "nasi kuning"] },
  { id: "martabak", keywords: ["martabak", "terang bulan"] },
  { id: "bakso-soto", keywords: ["bakso", "soto", "mie ayam bakso"] },
  { id: "sweets", keywords: ["sweets", "dessert", "manis", "es krim", "ice cream", "cake", "kue", "puding", "pudding", "cokelat", "coklat", "donat", "roti bakar"] },
  { id: "bakmie", keywords: ["bakmie", "bakmi", "mie", "noodle", "kwetiau", "bihun"] },
];

export function formatRupiah(value) {
  const n = Math.max(0, Math.round(Number(value) || 0));
  return `Rp${n.toLocaleString("id-ID")}`;
}

function coordOrNull(value, min, max) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}
export function latOrNull(value) {
  return coordOrNull(value, -90, 90);
}
export function lngOrNull(value) {
  return coordOrNull(value, -180, 180);
}

// --- Lokasi antar pelanggan ---
// Urutan: pilihan eksplisit di sheet Pilih lokasi
// (sessionStorage tinulung-tfood-destination {label, lat, lng})
// -> titik jemput presisi Beranda sesi ini
// (tinulung-precise-pickup, format {label, short, street, lat, lon})
// -> null (UI jujur: ongkir dihitung saat pesan).
export function readTFoodDestination() {
  try {
    const raw = sessionStorage.getItem(TFOOD_DESTINATION_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      const lat = latOrNull(d?.lat);
      const lng = lngOrNull(d?.lng ?? d?.lon);
      if (lat != null && lng != null) {
        return { label: String(d.label || "").trim(), lat, lng };
      }
    }
  } catch { /* abaikan */ }
  const pickup = readPrecisePickup();
  if (pickup) {
    const lat = latOrNull(pickup.lat);
    const lng = lngOrNull(pickup.lon);
    if (lat != null && lng != null) {
      return {
        label: String(pickup.street || pickup.short || pickup.label || "").trim(),
        lat,
        lng,
      };
    }
  }
  return null;
}

export function saveTFoodDestination(destination) {
  const lat = latOrNull(destination?.lat);
  const lng = lngOrNull(destination?.lng ?? destination?.lon);
  if (lat == null || lng == null) return null;
  const value = { label: String(destination.label || "").trim(), lat, lng };
  try {
    sessionStorage.setItem(TFOOD_DESTINATION_KEY, JSON.stringify(value));
    window.dispatchEvent(new Event(TFOOD_DESTINATION_EVENT));
  } catch { /* abaikan */ }
  return value;
}

// --- Ambil warung publik ---
// Mengembalikan { status: "ok" | "error", merchants } — 503/jaringan
// = "error" (UI menampilkan gagal muat + coba lagi, bukan kosong
// seolah tidak ada warung).
export async function fetchTFoodMerchants() {
  const r = await apiFetch("/food/merchants");
  if (!r.ok) return { status: "error", merchants: [] };
  const merchants = Array.isArray(r.data?.merchants) ? r.data.merchants : [];
  return { status: "ok", merchants };
}

// --- Hitungan per warung ---

export function haversineKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Nominal ongkir estimasi dari jarak garis lurus (tarif T-Food
// resmi; jangan tampilkan rinciannya). null bila jarak tidak ada.
export function estimateOngkir(distanceKm) {
  if (distanceKm == null || !Number.isFinite(distanceKm)) return null;
  const km = Math.max(0, distanceKm);
  const first = Math.min(km, 10);
  const rest = Math.max(0, km - 10);
  return Math.round(3000 + 1800 * first + 1600 * rest);
}

// Estimasi menit sampai: persiapan wajar warung + perjalanan
// ±500 m per menit. Hanya bila jarak ada; selalu berlabel ±.
export function estimateMinutes(distanceKm) {
  if (distanceKm == null || !Number.isFinite(distanceKm)) return null;
  return Math.max(10, Math.ceil(15 + (Math.max(0, distanceKm) * 1000) / 500));
}

function menitDari(jam) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(jam || "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// Menit lagi warung tutup (< 60) dari jam_operasional asli
// (Asia/Jakarta, termasuk luberan lewat tengah malam), fallback
// jam_buka/jam_tutup lama. null = tidak tutup dalam sejam /
// jadwal tidak diketahui / buka 24 jam hari ini.
export function closingInMinutes(merchant, now = new Date()) {
  const { hari, menit } = jakartaHariMenit(now);
  const jam = parseJamOperasional(merchant?.jam_operasional);
  if (jam) {
    const kemarin = hari === 1 ? 7 : hari - 1;
    const jadwalKemarin = jam[String(kemarin)];
    if (jadwalKemarin) {
      const bukaK = menitDari(jadwalKemarin.buka);
      const tutupK = menitDari(jadwalKemarin.tutup);
      if (bukaK != null && tutupK != null && tutupK < bukaK && menit < tutupK) {
        const sisa = tutupK - menit;
        return sisa > 0 && sisa < 60 ? sisa : null;
      }
    }
    const jadwalHariIni = jam[String(hari)];
    if (!jadwalHariIni) return null;
    const buka = menitDari(jadwalHariIni.buka);
    const tutup = menitDari(jadwalHariIni.tutup);
    if (buka == null || tutup == null || buka === tutup) return null;
    // Tutup hari ini (tutup > buka) atau besok pagi (tutup < buka,
    // sisa dihitung melewati tengah malam).
    const sisa = tutup > buka ? tutup - menit : 1440 - menit + tutup;
    return sisa > 0 && sisa < 60 ? sisa : null;
  }
  const buka = menitDari(merchant?.jam_buka);
  const tutup = menitDari(merchant?.jam_tutup);
  if (tutup == null || (buka != null && buka === tutup)) return null;
  const sisa =
    buka != null && tutup < buka
      ? menit >= buka
        ? 1440 - menit + tutup
        : tutup - menit
      : tutup - menit;
  return sisa > 0 && sisa < 60 ? sisa : null;
}

function livePromos(merchant, now = new Date()) {
  const at = now.getTime();
  return (Array.isArray(merchant?.promos) ? merchant.promos : []).filter((p) => {
    if (!p || !(Number(p.persen_diskon) > 0)) return false;
    const mulai = p.mulai_at ? new Date(p.mulai_at).getTime() : null;
    const selesai = p.selesai_at ? new Date(p.selesai_at).getTime() : null;
    if (mulai != null && Number.isFinite(mulai) && at < mulai) return false;
    if (selesai != null && Number.isFinite(selesai) && at > selesai) return false;
    return true;
  });
}

// Perkaya satu warung publik dengan angka tampilan kartu.
// menus hanya yang aktif + tersedia (publik memang begitu, disaring
// ulang supaya aman bila sumber berubah).
export function enrichMerchant(merchant, destination, now = new Date()) {
  const menus = (Array.isArray(merchant?.menus) ? merchant.menus : []).filter(
    (m) => m && m.aktif !== false && m.tersedia !== false,
  );
  const prices = menus
    .map((m) => Number(m.harga))
    .filter((n) => Number.isFinite(n) && n >= 0);
  const categories = [];
  for (const menu of menus) {
    const kategori = String(menu.kategori || "").trim();
    if (kategori && !categories.includes(kategori)) categories.push(kategori);
  }
  const lat = latOrNull(merchant?.latitude);
  const lng = lngOrNull(merchant?.longitude);
  const distanceKm =
    lat != null && lng != null && destination
      ? haversineKm({ lat, lng }, destination)
      : null;
  const promos = livePromos(merchant, now).sort(
    (a, b) => Number(b.persen_diskon) - Number(a.persen_diskon),
  );
  const ratingCount = Math.max(0, Math.round(Number(merchant?.rating_count) || 0));
  const ratingAvg = Number(merchant?.rating_avg);
  return {
    ...merchant,
    menus,
    minPrice: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    categories,
    distanceKm,
    ongkir: estimateOngkir(distanceKm),
    etaMinutes: estimateMinutes(distanceKm),
    bestPromo: promos[0] || null,
    promos,
    ratingCount,
    ratingAvg: ratingCount > 0 && Number.isFinite(ratingAvg) ? ratingAvg : null,
    closingIn: closingInMinutes(merchant, now),
  };
}

export function enrichMerchants(merchants, destination, now = new Date()) {
  return (Array.isArray(merchants) ? merchants : []).map((m) =>
    enrichMerchant(m, destination, now),
  );
}

// --- Saringan + urutan ---

function haystack(merchant) {
  const parts = [merchant?.nama, merchant?.alamat];
  for (const menu of merchant?.menus || []) {
    parts.push(menu.nama, menu.kategori, menu.deskripsi);
  }
  return parts.filter(Boolean).join(" \n ").toLowerCase();
}

export function merchantMatchesQuery(merchant, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  return q.split(/\s+/).every((word) => haystack(merchant).includes(word));
}

// Menu pertama yang cocok dengan pencarian (ditampilkan di kartu
// supaya hasil pencarian menu terlihat alasannya).
export function matchedMenu(merchant, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return null;
  return (
    (merchant?.menus || []).find((menu) =>
      `${menu.nama || ""} ${menu.kategori || ""}`.toLowerCase().includes(q),
    ) || null
  );
}

export function merchantMatchesCategory(merchant, categoryId) {
  if (!categoryId) return true;
  const category = TFOOD_CATEGORIES.find((c) => c.id === categoryId);
  if (!category) return true;
  const text = haystack(merchant);
  return category.keywords.some((keyword) => text.includes(keyword));
}

// chip: "all" | "under5k" (ongkir estimasi < Rp5.000; tanpa
// koordinat tidak lolos — UI menjelaskan perlu lokasi) |
// "menu30k" (ada menu ≤ Rp30.000) | "nearest" (tanpa saringan,
// urut jarak).
export function merchantMatchesChip(merchant, chip) {
  if (chip === "under5k") return merchant.ongkir != null && merchant.ongkir < 5000;
  if (chip === "menu30k") return merchant.minPrice != null && merchant.minPrice <= 30000;
  return true;
}

const nullLast = (value) => (value == null || !Number.isFinite(value) ? Infinity : value);

// sort: "default" (promo + rating + jarak) | "nearest" | "cheap"
// (ongkir estimasi termurah). Yang tanpa angka selalu di belakang.
export function sortMerchants(merchants, sort = "default") {
  const list = [...(Array.isArray(merchants) ? merchants : [])];
  if (sort === "nearest") {
    return list.sort(
      (a, b) =>
        nullLast(a.distanceKm) - nullLast(b.distanceKm) ||
        String(a.nama || "").localeCompare(String(b.nama || "")),
    );
  }
  if (sort === "cheap") {
    return list.sort(
      (a, b) =>
        nullLast(a.ongkir) - nullLast(b.ongkir) ||
        nullLast(a.distanceKm) - nullLast(b.distanceKm) ||
        String(a.nama || "").localeCompare(String(b.nama || "")),
    );
  }
  return list.sort(
    (a, b) =>
      Number(Boolean(b.bestPromo)) - Number(Boolean(a.bestPromo)) ||
      nullLast(b.ratingAvg) - nullLast(a.ratingAvg) ||
      nullLast(a.distanceKm) - nullLast(b.distanceKm) ||
      String(a.nama || "").localeCompare(String(b.nama || "")),
  );
}

export function filterMerchants(merchants, { query = "", category = null, chip = "all", sort = "default" } = {}) {
  const filtered = (Array.isArray(merchants) ? merchants : []).filter(
    (m) =>
      merchantMatchesQuery(m, query) &&
      merchantMatchesCategory(m, category) &&
      merchantMatchesChip(m, chip),
  );
  return sortMerchants(filtered, chip === "nearest" ? "nearest" : sort);
}
