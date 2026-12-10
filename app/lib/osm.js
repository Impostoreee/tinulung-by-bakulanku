// Peta Tinulung memakai OpenStreetMap — gratis, tanpa API key, tanpa kartu.
// - Geocoding / saran alamat: Nominatim (OSM), batas pemakaian wajar
//   ~1 permintaan/detik — pemanggil WAJIB debounce (lihat AddressInput).
// - Jarak & rute jalan: OSRM (router.project-osrm.org), gratis, tanpa key.
// - Tile peta: tile.openstreetmap.org, wajib tampilkan atribusi
//   "© OpenStreetMap contributors" (sudah ada di OsmMap).
// Google Maps API key TIDAK lagi dipakai di website ini (key di Google
// Cloud tetap ada, hanya tidak dipakai). Bila Nominatim/OSRM gagal,
// pemanggil fallback ke jarak manual — jangan tampilkan error mentah.

export const MADIUN_CENTER = { lat: -7.6298, lon: 111.5239 };
export const MADIUN_ZOOM = 12;

// Kotak wilayah Karesidenan Madiun untuk membatasi saran alamat:
// minlon,maxlat,maxlon,minlat (format viewbox Nominatim).
const VIEWBOX = "111.0,-7.2,111.9,-8.0";

function shortLabel(displayName) {
  return (displayName || "").split(",").slice(0, 2).join(",").trim();
}

async function nominatim(query, bounded) {
  const params = new URLSearchParams({
    format: "jsonv2",
    q: query,
    // Minta lebih banyak (10) lalu urutkan di bawah dan ambil 5 terbaik:
    // dengan limit 5, tempat terkenal seperti "Stasiun Madiun" bisa
    // terdesak keluar oleh hasil yang kurang relevan ("Parkir Stasiun
    // Madiun", "Stasiun Babadan") saat pengguna baru mengetik "Stasiun".
    limit: "10",
    countrycodes: "id",
    "accept-language": "id",
  });
  if (bounded) {
    params.set("viewbox", VIEWBOX);
    params.set("bounded", "1");
  }
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`);
  if (!res.ok) throw new Error("Nominatim gagal");
  const data = await res.json();
  return (Array.isArray(data) ? data : []).map((d) => ({
    label: d.display_name,
    short: shortLabel(d.display_name),
    lat: Number(d.lat),
    lon: Number(d.lon),
    importance: Number(d.importance) || 0,
    type: d.type || "",
    class: d.class || "",
  }));
}

// Urutkan saran: (1) nama depan hasil diawali kata kunci yang diketik
// ("Stasiun" → "Stasiun Madiun" di atas "Parkir Stasiun Madiun");
// (2) stasiun/tempat terkenal (class railway, importance tinggi);
// (3) importance Nominatim. Kembalikan 5 terbaik, tanpa field bantu.
function rankSuggestions(query, results) {
  const q = (query || "").trim().toLowerCase();
  const firstWord = (s) => (s.short || s.label || "").split(",")[0].trim().toLowerCase();
  const starts = (s) => firstWord(s).startsWith(q);
  const isStation = (s) => s.class === "railway" || s.type === "station" || s.type === "railway_station";
  return results
    .slice()
    .sort((a, b) => {
      if (starts(a) !== starts(b)) return starts(a) ? -1 : 1;
      if (isStation(a) !== isStation(b)) return isStation(a) ? -1 : 1;
      return (b.importance || 0) - (a.importance || 0);
    })
    .slice(0, 5)
    .map(({ label, short, lat, lon }) => ({ label, short, lat, lon }));
}

// Cari alamat (debounce di pemanggil). Utamakan hasil di Madiun Raya;
// bila tidak ada, coba lagi tanpa batas wilayah. Bila hasil lokal ADA
// tapi tidak ada yang diawali kata kunci ("Stasiun" → hanya "Stasiun
// Babadan"/"Stasiun Caruban", tanpa "Stasiun Madiun" sendiri), gabungkan
// juga hasil tanpa batas wilayah lalu urutkan — supaya tempat terkenal
// tidak hilang hanya karena pencarian lokal mengembalikan hasil lain.
export async function geocodeAddress(query) {
  const q = (query || "").trim();
  if (q.length < 3) return [];
  const local = await nominatim(q, true);
  const startsWithQuery = (s) =>
    (s.short || s.label || "").split(",")[0].trim().toLowerCase().startsWith(q.toLowerCase());
  if (local.length > 0 && local.some(startsWithQuery)) return rankSuggestions(q, local);
  const global = await nominatim(q, false).catch(() => []);
  const merged = local.concat(
    global.filter((g) => !local.some((l) => l.lat === g.lat && l.lon === g.lon))
  );
  return rankSuggestions(q, merged);
}

// Jarak & rute jalan antar dua titik (driving). Mengembalikan
// { km (1 desimal), minutes, geometry: [[lat, lon], ...] } atau null bila gagal.
// Batas waktu 12 detik: tanpa ini, fetch yang menggantung membuat
// pemanggil menunggu selamanya (pernah membuat daftar layanan macet
// di "Memuat…" karena status rute tidak pernah selesai).
export async function routeBetween(from, to) {
  const url =
    `https://router.project-osrm.org/route/v1/driving/` +
    `${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  let res;
  try {
    res = await fetch(url, { signal: ctrl.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) return null;
  const data = await res.json();
  const route = data && data.routes && data.routes[0];
  if (!route) return null;
  const km = Math.max(1, Math.round((route.distance / 1000) * 10) / 10);
  return {
    km,
    minutes: Math.round(route.duration / 60),
    geometry: (route.geometry && route.geometry.coordinates || []).map(([lon, lat]) => [lat, lon]),
  };
}

// Balik geocoding: alamat terdekat dari satu titik peta (untuk
// "Pilih dari peta"). Mengembalikan { label, short, lat, lon } atau null.
export async function reverseGeocode(lat, lon) {
  const params = new URLSearchParams({
    format: "jsonv2",
    lat: String(lat),
    lon: String(lon),
    zoom: "18",
    "accept-language": "id",
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`);
  if (!res.ok) return null;
  const d = await res.json();
  if (!d || !d.display_name) return null;
  return {
    label: d.display_name,
    short: shortLabel(d.display_name),
    lat: Number(d.lat),
    lon: Number(d.lon),
  };
}

// Lokasi perangkat (bila diizinkan pengguna): geolokasi + balik geocoding
// supaya kolom jemput terisi otomatis dan jarak rute bisa dihitung
// OSRM tanpa menunggu pengguna mengetik jemput manual. Mengembalikan
// place { label, short, lat, lon } atau null bila ditolak/gagal.
export async function locateMe() {
  if (typeof navigator === "undefined" || !navigator.geolocation) return null;
  const pos = await new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
      timeout: 8000,
      maximumAge: 60000,
    });
  });
  if (!pos) return null;
  const { latitude, longitude } = pos.coords;
  const place = await reverseGeocode(latitude, longitude).catch(() => null);
  return (
    place || {
      label: "Lokasi saya",
      short: "Lokasi saya",
      lat: latitude,
      lon: longitude,
    }
  );
}

// Tautan "Buka Rute" ke openstreetmap.org (bila koordinat diketahui),
// kalau tidak, ke peta Madiun Raya.
export function osmDirectionsUrl(from, to) {
  if (from && to) {
    return `https://www.openstreetmap.org/directions?from=${from.lat}%2C${from.lon}&to=${to.lat}%2C${to.lon}`;
  }
  return `https://www.openstreetmap.org/#map=${MADIUN_ZOOM}/${MADIUN_CENTER.lat}/${MADIUN_CENTER.lon}`;
}
