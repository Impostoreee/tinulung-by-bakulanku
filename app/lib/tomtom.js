// Peta Tinulung memakai TomTom Maps.
// - Tampilan peta: tile raster TomTom (Map Display API v1,
//   `map/1/tile/basic/main|night`) dirender lewat MapLibre GL JS
//   (CDN, tanpa npm install) — mesin yang sama dengan TomTom Maps SDK
//   for JavaScript yang baru.
// - Saran alamat: TomTom Search API v2 — Fuzzy Search (typeahead).
// - Alamat dari titik di peta: TomTom Search API v2 — Reverse Geocode.
// - Jarak & rute jalan: TomTom Routing API v1 — calculateRoute,
//   travelMode=car untuk SEMUA layanan dulu. CATATAN: TomTom v1 juga
//   punya travelMode=motorcycle, tapi belum dipakai — jarak/durasi
//   mobil bisa beda beberapa % dari rute lama dulu dan dari rute motor
//   sungguhan, jadi bandingkan dulu beberapa rute Madiun sebelum
//   merge; rumus tarif TIDAK berubah, hanya sumber jaraknya.
// - Kuota gratis TomTom (Freemium): 50.000 tile/hari + 2.500
//   request non-tile/hari, tanpa kartu kredit.
//
// CATATAN SDK: tugas awal meminta loader TomTom Maps SDK for Web 6.x
// via CDN, tetapi SDK itu SUDAH deprecated 1 Feb 2025 dan endpoint
// CDN-nya DITARIK 1 Feb 2026 (kini menjawab 404). Penggantinya,
// TomTom Maps SDK for JavaScript (@tomtom-org/maps-sdk, GA Nov 2026),
// hanya tersedia lewat npm + bundler, bukan CDN. Karena repo ini
// memuat peta lewat CDN tanpa npm, loader di sini memakai MapLibre
// GL JS (open source, mesin yang sama dengan SDK baru) + tile
// TomTom langsung — BUKAN SDK 6.x. Bila suatu hari repo memakai
// npm untuk peta, ganti loader ini dengan @tomtom-org/maps-sdk.
//
// API key DIBACA dari env NEXT_PUBLIC_TOMTOM_API_KEY (client).
// Semua panggilan TomTom dilakukan dari browser (pola yang sama
// seperti OSM dulu) — TIDAK ADA panggilan peta dari server: tarif
// memakai distance_km yang dihitung klien dan dikirim saat buat
// order, jadi TIDAK BUTUH key server-only. Jangan pernah menaruh
// key apa pun di kode/repo/contoh.
//
// Bila key belum diset: isTomTomConfigured() false — komponen peta
// menampilkan pesan ramah (bukan blank/crash), saran alamat
// dimatikan diam-diam (geocodeAddress mengembalikan []), dan
// alamat tetap bisa diketik manual; routeBetween() mengembalikan
// null seperti saat rute lama gagal dulu (pemanggil sudah menangani
// null: tarif kembali ke jarak contoh).

export const MADIUN_CENTER = { lat: -7.6298, lon: 111.5239 };
export const MADIUN_ZOOM = 12;

// Bias saran alamat ke Karesidenan Madiun: radius ~60 km dari pusat
// Madiun (bias, bukan batas keras — hasil di luar wilayah tetap bisa
// muncul bila lebih relevan).
const MADIUN_BIAS_RADIUS_M = 60000;

export function tomtomApiKey() {
  return (process.env.NEXT_PUBLIC_TOMTOM_API_KEY || "").trim();
}

export function isTomTomConfigured() {
  return tomtomApiKey().length > 0;
}

// URL tile raster TomTom (Map Display API v1): layer basic, style
// main (terang) / night (gelap). Dipakai MapLibre sebagai raster source.
export function tomtomTileUrl(dark) {
  const key = tomtomApiKey();
  return `https://api.tomtom.com/map/1/tile/basic/${dark ? "night" : "main"}/{z}/{x}/{y}.png?key=${encodeURIComponent(key)}`;
}

// Style MapLibre dengan dua layer raster TomTom (terang + gelap);
// komponen mengganti visibility-nya saat mode gelap berubah, tanpa
// membuat ulang peta.
export function tomtomMapStyle() {
  return {
    version: 8,
    sources: {
      "tt-day": { type: "raster", tiles: [tomtomTileUrl(false)], tileSize: 256, attribution: "© TomTom" },
      "tt-night": { type: "raster", tiles: [tomtomTileUrl(true)], tileSize: 256, attribution: "© TomTom" },
    },
    layers: [
      { id: "tt-day", type: "raster", source: "tt-day" },
      { id: "tt-night", type: "raster", source: "tt-night", layout: { visibility: "none" } },
    ],
  };
}

// Muat MapLibre GL JS dari CDN saat runtime (tanpa npm install),
// sekali saja, lalu dipakai ulang oleh semua peta.
const MAPLIBRE_CSS = "https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css";
const MAPLIBRE_JS = "https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js";

export function loadTomTomMap() {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (!isTomTomConfigured()) return Promise.reject(new Error("TomTom belum dikonfigurasi"));
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (window.__tinulungMapLibre) return window.__tinulungMapLibre;
  window.__tinulungMapLibre = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${MAPLIBRE_CSS}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = MAPLIBRE_CSS;
      document.head.appendChild(link);
    }
    const script = document.createElement("script");
    script.src = MAPLIBRE_JS;
    script.onload = () =>
      window.maplibregl ? resolve(window.maplibregl) : reject(new Error("MapLibre gagal dimuat"));
    script.onerror = () => reject(new Error("MapLibre gagal dimuat"));
    document.head.appendChild(script);
  });
  return window.__tinulungMapLibre;
}

function shortLabel(label) {
  return (label || "").split(",").slice(0, 2).join(",").trim();
}

async function fetchJson(url, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapSearchResult(r) {
  if (!r || !r.position) return null;
  const addr = (r.address && r.address.freeformAddress) || "";
  const poiName = (r.poi && r.poi.name) || "";
  const label = poiName ? (addr ? `${poiName}, ${addr}` : poiName) : addr;
  if (!label) return null;
  return {
    label,
    short: shortLabel(label),
    lat: Number(r.position.lat),
    lon: Number(r.position.lon),
    score: Number(r.score) || 0,
  };
}

async function fuzzySearch(query, biased) {
  const params = new URLSearchParams({
    key: tomtomApiKey(),
    language: "id-ID",
    countrySet: "ID",
    typeahead: "true",
    limit: "10",
  });
  if (biased) {
    params.set("lat", String(MADIUN_CENTER.lat));
    params.set("lon", String(MADIUN_CENTER.lon));
    params.set("radius", String(MADIUN_BIAS_RADIUS_M));
  }
  const data = await fetchJson(
    `https://api.tomtom.com/search/2/search/${encodeURIComponent(query)}.json?${params}`
  );
  const results = (data && Array.isArray(data.results) ? data.results : [])
    .map(mapSearchResult)
    .filter(Boolean)
    .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
  // Hilangkan duplikat koordinat yang sama.
  return results.filter(
    (s, i, arr) => arr.findIndex((x) => x.lat === s.lat && x.lon === s.lon) === i
  );
}

// Urutkan saran: (1) nama depan hasil diawali kata kunci yang diketik
// ("Stasiun" → "Stasiun Madiun" di atas "Parkir Stasiun Madiun");
// (2) skor TomTom. Kembalikan 5 terbaik, tanpa field bantu.
function rankSuggestions(query, results) {
  const q = (query || "").trim().toLowerCase();
  const firstWord = (s) => (s.short || s.label || "").split(",")[0].trim().toLowerCase();
  const starts = (s) => firstWord(s).startsWith(q);
  return results
    .slice()
    .sort((a, b) => {
      if (starts(a) !== starts(b)) return starts(a) ? -1 : 1;
      return (b.score || 0) - (a.score || 0);
    })
    .slice(0, 5)
    .map(({ label, short, lat, lon }) => ({ label, short, lat, lon }));
}

// Cari alamat (debounce di pemanggil). Utamakan hasil di Madiun Raya;
// bila tidak ada, coba lagi tanpa bias wilayah. Bila hasil lokal ADA
// tapi tidak ada yang diawali kata kunci, gabungkan juga hasil
// tanpa bias lalu urutkan — supaya tempat terkenal tidak hilang
// hanya karena pencarian lokal mengembalikan hasil lain.
export async function geocodeAddress(query) {
  const q = (query || "").trim();
  if (q.length < 3) return [];
  if (!isTomTomConfigured()) return [];
  const local = await fuzzySearch(q, true).catch(() => []);
  const startsWithQuery = (s) =>
    (s.short || s.label || "").split(",")[0].trim().toLowerCase().startsWith(q.toLowerCase());
  if (local.length > 0 && local.some(startsWithQuery)) return rankSuggestions(q, local);
  const global = await fuzzySearch(q, false).catch(() => []);
  const merged = local.concat(
    global.filter((g) => !local.some((l) => l.lat === g.lat && l.lon === g.lon))
  );
  return rankSuggestions(q, merged);
}

// Jarak & rute jalan antar dua titik (travelMode=car untuk semua
// layanan dulu — lihat catatan di atas file). Mengembalikan
// { km (1 desimal, min 1), minutes, geometry: [[lat, lon], ...] }
// atau null bila gagal. Batas waktu 12 detik: tanpa ini, fetch yang
// menggantung membuat pemanggil menunggu selamanya (pernah membuat
// daftar layanan macet di "Memuat…" karena status rute tidak pernah
// selesai). traffic=false: durasi memakai kecepatan tipikal, bukan
// macet saat itu — tarif tidak berubah-ubah karena macet sesaat.
export async function routeBetween(from, to) {
  return routeVia([from, to]);
}

// Rute melewati banyak titik (multi-stop, Andrea 11 Des 03:38 WIB):
// jemput -> pemberhentian (maks 5) -> tujuan. TomTom Routing
// menerima beberapa waypoint dalam satu panggilan (dipisah ":");
// jarak + durasi TOTAL seluruh rute, geometri gabungan semua leg.
// Tarif dihitung dari jarak total ini (tanpa biaya tambahan per stop).
export async function routeVia(points) {
  if (!isTomTomConfigured()) return null;
  if (!points || points.length < 2) return null;
  const locations = points.map((p) => `${p.lat},${p.lon}`).join(":");
  // avoid=tollRoads (Andrea 11 Des 09:25 WIB): tarif Tinulung TIDAK
  // termasuk biaya tol, jadi jarak + garis rute dihitung dari rute
  // NON-TOL. Sebelumnya rute keluar kota otomatis diarahkan TomTom
  // lewat tol (paling cepat), padahal tolnya tidak tertagih ke
  // pelanggan. Rute non-tol biasanya lebih panjang beberapa % — tarif
  // antarkota bisa sedikit naik, tapi itu jarak yang benar-benar
  // ditempuh driver tanpa tol.
  //
  // Jalur utama/jalan besar (Andrea 11 Des 18:49 WIB): sejak non-tol,
  // rute Ponorogo -> Madiun digambar menyusuri jalan kecil/masuk desa,
  // bukan jalan raya utama. routeType=fastest (optimasi waktu tempuh,
  // BUKAN shortest/eco yang memotong jalan desa demi jarak/bahan
  // bakar) sudah terpasang sejak awal dan dipertahankan; yang
  // ditambah avoid=unpavedRoads supaya jalan tak beraspal/jalan desa
  // kecil dihindari dan rute menempel jalur utama beraspal. Parameter
  // `avoid` TomTom Routing v1 memang boleh diulang untuk beberapa
  // nilai. Catatan jujur: jalan desa BERASPAL yang benar-benar lebih
  // cepat menurut data TomTom masih mungkin dipilih — tidak ada
  // parameter resmi "hanya jalan utama" di Routing v1.
  const params = new URLSearchParams({
    key: tomtomApiKey(),
    travelMode: "car",
    traffic: "false",
    routeType: "fastest",
  });
  params.append("avoid", "tollRoads");
  params.append("avoid", "unpavedRoads");
  const data = await fetchJson(
    `https://api.tomtom.com/routing/1/calculateRoute/${locations}/json?${params}`
  );
  const route = data && data.routes && data.routes[0];
  if (!route || !route.summary) return null;
  const geometry = [];
  (route.legs || []).forEach((leg) => {
    (leg.points || []).forEach((p) => {
      const lat = Number(p.latitude);
      const lon = Number(p.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) geometry.push([lat, lon]);
    });
  });
  const km = Math.max(1, Math.round((route.summary.lengthInMeters / 1000) * 10) / 10);
  return {
    km,
    minutes: Math.round(route.summary.travelTimeInSeconds / 60),
    geometry,
  };
}

// Balik geocoding: alamat terdekat dari satu titik peta (untuk
// "Pilih dari peta"). Mengembalikan { label, short, lat, lon } atau null.
export async function reverseGeocode(lat, lon) {
  if (!isTomTomConfigured()) return null;
  const params = new URLSearchParams({ key: tomtomApiKey(), language: "id-ID" });
  const data = await fetchJson(
    `https://api.tomtom.com/search/2/reverseGeocode/${lat},${lon}.json?${params}`
  );
  const addr = data && data.addresses && data.addresses[0];
  const freeform = addr && addr.address && addr.address.freeformAddress;
  if (!freeform) return null;
  return {
    label: freeform,
    short: shortLabel(freeform),
    lat: Number(addr.position.lat),
    lon: Number(addr.position.lon),
  };
}

// Lokasi perangkat (bila diizinkan pengguna): geolokasi + balik geocoding
// supaya kolom jemput terisi otomatis dan jarak rute bisa dihitung
// TomTom tanpa menunggu pengguna mengetik jemput manual. Mengembalikan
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

// Tautan "Buka Rute" ke TomTom Maps (bila koordinat diketahui),
// kalau tidak, ke peta Madiun Raya. CATATAN: format deep-link
// tomtom.com/maps/route ini BELUM terverifikasi dengan klik live —
// cek saat uji dengan API key sungguhan.
export function tomtomMapsDirectionsUrl(from, to) {
  if (from && to) {
    return `https://www.tomtom.com/maps/route?origin=${from.lat},${from.lon}&destination=${to.lat},${to.lon}`;
  }
  return `https://www.tomtom.com/maps/?center=${MADIUN_CENTER.lat},${MADIUN_CENTER.lon}&zoom=${MADIUN_ZOOM}`;
}

// Tautan ke satu titik di TomTom Maps (dipakai halaman admin SOS).
// Format deep-link ini juga BELUM terverifikasi dengan klik live.
export function tomtomMapsPointUrl(lat, lon) {
  return `https://www.tomtom.com/maps/?center=${lat},${lon}&zoom=16`;
}
