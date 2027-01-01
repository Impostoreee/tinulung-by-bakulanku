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
// null seperti saat rute lama gagal dulu (pemanggil wizard kini
// mengunci tombol Pesan sampai rute titik saat ini berhasil —
// tarif jarak contoh tidak pernah ditampilkan seolah tarif asli).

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
      "tt-day": { type: "raster", tiles: [tomtomTileUrl(false)], tileSize: 256, attribution: "© TomTom", minzoom: 0, maxzoom: 19 },
      "tt-night": { type: "raster", tiles: [tomtomTileUrl(true)], tileSize: 256, attribution: "© TomTom", minzoom: 0, maxzoom: 19 },
    },
    // Hanya SATU layer ubin yang visible (performa 12 Des 2026):
    // sebelumnya terang+gelap sama-sama visible sehingga setiap
    // ubin diunduh dua kali. Layer gelap mulai tersembunyi dan
    // baru dimuat saat mode gelap dinyalakan (TomTomMap mengatur
    // visibility kedua layer); latar tt-bg menutup area yang
    // ubinnya masih diunduh.
    layers: [
      { id: "tt-bg", type: "background", paint: { "background-color": "#edf1f8" } },
      { id: "tt-night", type: "raster", source: "tt-night", layout: { visibility: "none" }, paint: { "raster-fade-duration": 0 } },
      { id: "tt-day", type: "raster", source: "tt-day", paint: { "raster-fade-duration": 0 } },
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

// Nama jalan pendek dari objek address TomTom (Andrea 11 Des 2026
// 19:27 WIB: header Beranda menampilkan nama jalan asli perangkat,
// contoh "Jl. Anggrek No. 70", bukan "Lokasi saya"). Jalan + nomor
// bila ada; tanpa nama jalan jatuh ke kelurahan/kecamatan lalu kota.
// Null bila TomTom tidak memberi apa pun — pemanggil jujur memakai
// label cadangan, tidak mengarang nama jalan.
// Segmen pertama freeformAddress yang masuk akal sebagai nama
// jalan/tempat: lewati segmen yang hanya angka/kode pos atau nama
// negara. Di Indonesia freeform biasanya "Jalan Anggrek 70,
// Ponorogo, Jawa Timur" atau "70 Jalan Anggrek, ..." — segmen
// pertamanya nama jalan yang dicari Andrea.
function freeformFirstSegment(addr) {
  const freeform = String((addr && addr.freeformAddress) || "").trim();
  if (!freeform) return null;
  const country = String((addr && addr.country) || "").trim().toLowerCase();
  const segments = freeform
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => !/^\d[\d\s-]*$/.test(s))
    .filter((s) => s.toLowerCase() !== country);
  return segments[0] || null;
}

export function streetLabelFromAddress(addr) {
  if (!addr) return null;
  const street = String(addr.streetName || addr.street || "").trim();
  if (street) {
    const num = String(addr.streetNumber || addr.buildingNumber || "").trim();
    // streetNameAndNumber dari TomTom bisa berformat "70 Jalan
    // Anggrek" (nomor di depan); format Andrea "Jl. Anggrek
    // No. 70" — nama jalan dulu, nomor sesudah "No.".
    return num ? `${street} No. ${num}` : street;
  }
  const andNumber = String(addr.streetNameAndNumber || "").trim();
  if (andNumber) return andNumber;
  // Tanpa field nama jalan terstruktur, JANGAN buang respons:
  // segmen pertama freeformAddress biasanya tetap nama jalan/
  // tempatnya. Ini rantai yang sebelumnya hilang — respons berisi
  // freeform tetapi streetName kosong membuat label jatuh ke
  // cadangan "Lokasi saya".
  const first = freeformFirstSegment(addr);
  if (first) return first;
  const area = String(
    addr.neighbourhood ||
      addr.municipalitySubdivision ||
      addr.municipality ||
      addr.countrySubdivisionName ||
      addr.countrySubdivision ||
      ""
  ).trim();
  return area || null;
}

function streetLabel(addr) {
  return streetLabelFromAddress(addr);
}

// Jarak meter dua koordinat (haversine) — ambang perpindahan
// pemantauan lokasi Beranda.
export function distanceMeters(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(s));
}

async function fetchJson(url, timeoutMs = 12000, externalSignal = null) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  // Sinyal pemanggil (mis. kueri saran alamat yang sudah digantikan
  // ketikan baru) ikut membatalkan fetch ini.
  const onAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onAbort);
  }
}

// Seperti fetchJson, tetapi status HTTP ikut dikembalikan supaya
// kegagalan reverse geocode bisa dibedakan di konsol (403 kunci/
// produk belum aktif, 429 kuota, 400 parameter, 0 jaringan/timeout)
// tanpa menampilkan error teknis ke pelanggan dan tanpa mencatat
// koordinat presisi atau API key.
async function fetchJsonStatus(url, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return { data: null, status: res.status };
    return { data: await res.json(), status: res.status };
  } catch {
    return { data: null, status: 0 };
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

async function fuzzySearch(query, biased, signal = null) {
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
    `https://api.tomtom.com/search/2/search/${encodeURIComponent(query)}.json?${params}`,
    12000,
    signal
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
export async function geocodeAddress(query, signal = null) {
  const q = (query || "").trim();
  if (q.length < 3) return [];
  if (!isTomTomConfigured()) return [];
  if (signal && signal.aborted) return [];
  const local = await fuzzySearch(q, true, signal).catch(() => []);
  const startsWithQuery = (s) =>
    (s.short || s.label || "").split(",")[0].trim().toLowerCase().startsWith(q.toLowerCase());
  if (local.length > 0 && local.some(startsWithQuery)) return rankSuggestions(q, local);
  if (signal && signal.aborted) return [];
  const global = await fuzzySearch(q, false, signal).catch(() => []);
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

// --- Pemilihan rute jalan utama (Andrea 11 Des 18:54 WIB) ---
// avoid=unpavedRoads tidak cukup: jalan desa Ponorogo -> Madiun itu
// BERASPAL dan menurut TomTom tercepat, jadi rute tetap memotong
// desa. Karena itu routeVia kini meminta rute alternatif
// (maxAlternatives=3, alternativeType bawaan anyRoute = rute yang
// berbeda nyata) + sectionType=importantRoadStretch, lalu memilih
// rute dengan PORSI jarak di jalan penting/utama terbesar, dengan
// batas kewajaran terhadap rute tercepat: waktu tempuh <= +25% dan
// jarak <= +20%. Di antara yang lolos batas, porsi jalan penting
// terbesar menang (harus unggul >1% dari rute tercepat supaya tidak
// berpindah rute — dan mengubah tarif — demi selisih sepele); seri
// -> tercepat. Parameter sah menurut dokumentasi resmi TomTom
// Routing v1 (maxAlternatives 0-5; sectionType boleh diulang, nilai
// importantRoadStretch; satu-satunya larangan maxAlternatives adalah
// computeBestOrder=true, yang tidak dipakai — waypoint multi-stop
// tidak dilarang, jadi pemilihan berlaku juga untuk multi-stop).
// Fallback: tanpa alternatif / tanpa sections yang bisa dibandingkan,
// rute pertama (tercepat) dipakai seperti sebelumnya.
const MAIN_ROAD_MAX_TIME_RATIO = 1.25;
const MAIN_ROAD_MAX_DIST_RATIO = 1.2;
const MAIN_ROAD_MIN_RATIO_GAIN = 0.01;

function haversineMeters(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Geometri gabungan semua leg; titik sambungan antar-leg yang sama
// persis dibuang sekali supaya indeks sections (startPointIndex /
// endPointIndex atas titik rute) sedekat mungkin dengan geometri ini.
function routeGeometry(route) {
  const geometry = [];
  (route.legs || []).forEach((leg) => {
    (leg.points || []).forEach((p) => {
      const lat = Number(p.latitude);
      const lon = Number(p.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const last = geometry[geometry.length - 1];
      if (last && last[0] === lat && last[1] === lon) return;
      geometry.push([lat, lon]);
    });
  });
  return geometry;
}

// Porsi jarak rute yang berada di jalan penting/utama: total panjang
// section IMPORTANT_ROAD_STRETCH (interval indeks digabung dulu agar
// tumpang tindih tidak terhitung dua kali; panjang dihitung haversine
// antar titik geometri) dibagi panjang rute menurut summary.
// Mengembalikan null bila sections tidak ada/tidak bisa dinilai.
function importantRoadRatio(route, geometry) {
  const total = Number(route.summary && route.summary.lengthInMeters);
  if (!Array.isArray(route.sections) || !(total > 0) || geometry.length < 2) return null;
  const intervals = route.sections
    .filter((s) => s && s.sectionType === "IMPORTANT_ROAD_STRETCH")
    .map((s) => [
      Math.max(0, Math.min(geometry.length - 1, Number(s.startPointIndex) || 0)),
      Math.max(0, Math.min(geometry.length - 1, Number(s.endPointIndex) || 0)),
    ])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  if (intervals.length === 0) return 0;
  let covered = 0;
  let [curStart, curEnd] = intervals[0];
  const addInterval = (a, b) => {
    for (let i = a; i < b; i += 1) covered += haversineMeters(geometry[i], geometry[i + 1]);
  };
  intervals.slice(1).forEach(([a, b]) => {
    if (a <= curEnd) {
      curEnd = Math.max(curEnd, b);
    } else {
      addInterval(curStart, curEnd);
      curStart = a;
      curEnd = b;
    }
  });
  addInterval(curStart, curEnd);
  return Math.min(1, covered / total);
}

// Indeks rute terpilih dari daftar routes respons TomTom. Diekspor
// supaya logika pemilihannya bisa diuji dengan data contoh tanpa
// kunci TomTom (kunci hanya ada di env Vercel).
export function pickMainRoadRouteIndex(routes) {
  const list = (routes || []).filter((r) => r && r.summary);
  if (list.length <= 1) return 0;
  const scored = list.map((route, index) => ({
    index,
    time: Number(route.summary.travelTimeInSeconds) || Infinity,
    dist: Number(route.summary.lengthInMeters) || Infinity,
    ratio: importantRoadRatio(route, routeGeometry(route)),
  }));
  const fastest = scored.reduce((a, b) => (b.time < a.time ? b : a));
  // Tanpa porsi jalan penting rute tercepat, tidak ada pembanding
  // yang adil — pakai rute pertama seperti sebelumnya.
  if (fastest.ratio == null) return 0;
  let best = fastest;
  scored.forEach((c) => {
    if (c.ratio == null) return;
    if (c.time > fastest.time * MAIN_ROAD_MAX_TIME_RATIO) return;
    if (c.dist > fastest.dist * MAIN_ROAD_MAX_DIST_RATIO) return;
    if (c.ratio > best.ratio + 1e-9 || (Math.abs(c.ratio - best.ratio) <= 1e-9 && c.time < best.time)) {
      best = c;
    }
  });
  if (best.index !== fastest.index && best.ratio <= fastest.ratio + MAIN_ROAD_MIN_RATIO_GAIN) {
    return fastest.index;
  }
  return best.index;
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
  // Jalur utama/jalan besar (Andrea 11 Des 18:49 + 18:54 WIB): sejak
  // non-tol, rute Ponorogo -> Madiun menyusuri jalan kecil/masuk
  // desa. routeType=fastest dipertahankan (BUKAN shortest/eco) dan
  // avoid=unpavedRoads ditambah, tetapi jalan desa itu beraspal dan
  // tetap tercepat menurut TomTom, jadi rute tidak berubah. Langkah
  // lanjutan: minta 3 rute alternatif + sections jalan penting, lalu
  // pickMainRoadRouteIndex memilih rute berporsi jalan utama
  // terbesar dalam batas waktu +25% / jarak +20% dari tercepat.
  // Garis peta, jarak, estimasi menit, tarif, dan poin semuanya
  // berasal dari rute terpilih yang sama ini. Dampak tarif: jarak
  // rute jalan utama bisa berbeda dari rute desa (mis. tarif T-Car
  // Ponorogo -> Madiun Rp159.280 pada 18:54 WIB bisa berubah).
  // Fallback longgar bertahap (inspeksi #27): rute ketat
  // (hindari tol + jalan tak beraspal) bisa kosong/gagal untuk
  // titik yang hanya terhubung lewat jalan tak beraspal atau tol.
  // Sebelum menyerah, coba ulang makin longgar — tetap utamakan
  // non-tol: (1) tol+tak beraspal dihindari, (2) hanya tol
  // dihindari, (3) tanpa avoid. Setiap percobaan tetap meminta
  // alternatif + sections jalan penting, jadi pemilihan rute
  // jalan utama berlaku di semua tahap. Kegagalan kunci/kuota
  // (401/403/429) TIDAK diulang — melonggarkan avoid tidak
  // memperbaikinya dan hanya membakar kuota.
  const attempts = [["tollRoads", "unpavedRoads"], ["tollRoads"], []];
  let route = null;
  for (const avoid of attempts) {
    const params = new URLSearchParams({
      key: tomtomApiKey(),
      travelMode: "car",
      traffic: "false",
      routeType: "fastest",
      maxAlternatives: "3",
    });
    avoid.forEach((a) => params.append("avoid", a));
    params.append("sectionType", "importantRoadStretch");
    const { data, status } = await fetchJsonStatus(
      `https://api.tomtom.com/routing/1/calculateRoute/${locations}/json?${params}`
    );
    const routes = (data && data.routes) || [];
    const candidate = routes[pickMainRoadRouteIndex(routes)];
    if (candidate && candidate.summary) {
      route = candidate;
      break;
    }
    if (status === 401 || status === 403 || status === 429) break;
  }
  if (!route || !route.summary) return null;
  const geometry = routeGeometry(route);
  const km = Math.max(1, Math.round((route.summary.lengthInMeters / 1000) * 10) / 10);
  return {
    km,
    minutes: Math.round(route.summary.travelTimeInSeconds / 60),
    geometry,
  };
}

// Parsing respons Reverse Geocode v2 sesuai dokumentasi resmi
// TomTom: addresses[0].address { streetName, streetNumber,
// streetNameAndNumber, freeformAddress, municipalitySubdivision,
// municipality, countrySubdivision, ... } dan addresses[0].position
// berupa STRING "lat,lon" (bukan objek {lat, lon} seperti Fuzzy
// Search — parsing lama membaca position.lat sehingga lat/lon
// hasil reverse selalu NaN). Diekspor supaya bisa diuji dengan
// contoh respons dokumentasi tanpa kunci TomTom.
export function parseReverseGeocodeResponse(data, fallbackLat, fallbackLon) {
  const entry = data && Array.isArray(data.addresses) ? data.addresses[0] : null;
  const addr = entry && entry.address;
  if (!addr) return null;
  const street = streetLabel(addr);
  const freeform = String(addr.freeformAddress || "").trim();
  const label = freeform || street;
  if (!label) return null;
  let lat = Number(fallbackLat);
  let lon = Number(fallbackLon);
  if (typeof entry.position === "string") {
    const [pLat, pLon] = entry.position.split(",").map(Number);
    if (Number.isFinite(pLat) && Number.isFinite(pLon)) {
      lat = pLat;
      lon = pLon;
    }
  } else if (entry.position && typeof entry.position === "object") {
    const pLat = Number(entry.position.lat);
    const pLon = Number(entry.position.lon);
    if (Number.isFinite(pLat) && Number.isFinite(pLon)) {
      lat = pLat;
      lon = pLon;
    }
  }
  return {
    label,
    short: shortLabel(label),
    street,
    geocoded: true,
    lat,
    lon,
  };
}

// Cadangan terakhir bila Reverse Geocode gagal/kosong (mis. produk
// geocoding kunci belum aktif padahal Search jalan — saran alamat
// wizard memakai Fuzzy Search dengan kunci yang sama): Nearby
// Search (Search API v2) mencari tempat terdekat dari titik GPS,
// labelnya diambil dari alamat tempat itu. Nama jalan tetap dari
// data TomTom, tidak dikarang; jarak tempatnya dibatasi radius
// 1 km supaya tidak menamai lokasi dengan jalan yang jauh.
async function nearbyStreetLabel(lat, lon) {
  const params = new URLSearchParams({
    key: tomtomApiKey(),
    language: "id-ID",
    lat: String(lat),
    lon: String(lon),
    radius: "1000",
    limit: "5",
  });
  const { data, status } = await fetchJsonStatus(
    `https://api.tomtom.com/search/2/nearbySearch/.json?${params}`
  );
  const results = data && Array.isArray(data.results) ? data.results : [];
  const sorted = results
    .filter((r) => r && r.address)
    .sort((a, b) => (Number(a.dist) || Infinity) - (Number(b.dist) || Infinity));
  for (const r of sorted) {
    const street = streetLabel(r.address);
    const freeform = String(r.address.freeformAddress || "").trim();
    if (street || freeform) {
      const label = freeform || street;
      return {
        place: {
          label,
          short: shortLabel(label),
          street,
          geocoded: true,
          lat: Number(lat),
          lon: Number(lon),
        },
        status,
      };
    }
  }
  return { place: null, status };
}

// Balik geocoding: alamat terdekat dari satu titik peta (untuk
// "Pilih dari peta") dan nama jalan lokasi perangkat (header
// Beranda). Mengembalikan { label, short, street, geocoded, lat,
// lon } atau null.
//
// Debug 11 Des 2026 19:33 WIB (label Beranda selalu jatuh ke
// "Lokasi saya" padahal GPS dapat titik): endpoint, urutan lat,lon,
// dan language=id-ID semuanya sah menurut dokumentasi resmi
// (radius bawaan 10 km, entityType tidak dipasang), jadi kegagalan
// ada di respons/parsing, bukan format permintaan. Perbaikan:
// (1) parsing position string + rantai fallback label di atas;
// (2) coba ulang sekali tanpa language (bawaan NGT) + radius
// 500 m bila panggilan pertama gagal/kosong; (3) cadangan Nearby
// Search; (4) status HTTP kegagalan dicatat di konsol (tanpa
// koordinat/key) supaya penyebab berikutnya bisa dibedakan —
// 403 = kunci/produk, 429 = kuota, 400 = parameter, 0 = jaringan.
export async function reverseGeocode(lat, lon) {
  if (!isTomTomConfigured()) return null;
  const attempts = [
    new URLSearchParams({ key: tomtomApiKey(), language: "id-ID" }),
    new URLSearchParams({ key: tomtomApiKey(), radius: "500" }),
  ];
  let lastStatus = 0;
  for (const params of attempts) {
    const { data, status } = await fetchJsonStatus(
      `https://api.tomtom.com/search/2/reverseGeocode/${lat},${lon}.json?${params}`
    );
    lastStatus = status;
    const place = parseReverseGeocodeResponse(data, lat, lon);
    if (place) return place;
    // Respons 200 tetapi kosong: percobaan kedua (radius lebih
    // kecil, tanpa language) masih layak dicoba sekali.
  }
  const nearby = await nearbyStreetLabel(lat, lon).catch(() => ({ place: null, status: 0 }));
  if (nearby.place) return nearby.place;
  if (typeof console !== "undefined" && console.warn) {
    console.warn(
      `[tinulung] reverseGeocode gagal (HTTP ${lastStatus || "jaringan"}), nearbySearch HTTP ${nearby.status || "jaringan"} — label memakai cadangan`
    );
  }
  return null;
}


// Estimator posisi GPS multi-sampel (T-Bike/T-Car, Diioskyy
// 1 Jan 2027: akurasi jemput maksimal 4 m, hasil uji HP ±6 m).
// Browser tidak bisa memaksa sensor GPS; yang dibenahi adalah
// estimasinya: sampel segar digabung berbobot inverse-variance
// (1/accuracy^2, sampel lama meluruh), outlier lonjakan jauh
// ditolak, dan jendela direset bila perangkat benar-benar
// berpindah (dua sampel berurutan konsisten di tempat baru,
// atau kecepatan nyata) supaya titik tidak tertinggal.
// Akurasi estimasi = 2 x galat baku teoretis gabungan
// (sqrt(1/sum bobot)); faktor 2 karena galat GPS antar-sampel
// berkorelasi (bias multipath tidak hilang oleh rata-rata),
// jadi angka ini tidak pernah sekadar target 4 m.
export function createGpsEstimator(opts = null) {
  const windowMs = Number(opts?.windowMs) > 0 ? Number(opts.windowMs) : 45000;
  const decayMs = Number(opts?.decayMs) > 0 ? Number(opts.decayMs) : 20000;
  let origin = null;
  let samples = [];
  let pendingJump = null;

  const toXY = (lat, lon) => ({
    x: (lon - origin.lon) * 111320 * Math.cos((origin.lat * Math.PI) / 180),
    y: (lat - origin.lat) * 110540,
  });
  const toLatLon = (x, y) => ({
    lat: origin.lat + y / 110540,
    lon: origin.lon + x / (111320 * Math.cos((origin.lat * Math.PI) / 180)),
  });

  function estimate() {
    if (!samples.length) return null;
    const newest = samples[samples.length - 1].ts;
    let sw = 0, sx = 0, sy = 0, bestAcc = Infinity;
    for (const sm of samples) {
      const age = Math.max(0, newest - sm.ts);
      const w = Math.exp(-age / decayMs) / (Math.max(sm.accuracy, 1) ** 2);
      sw += w; sx += w * sm.x; sy += w * sm.y;
      if (sm.accuracy < bestAcc) bestAcc = sm.accuracy;
    }
    const x = sx / sw, y = sy / sw;
    let sr = 0;
    for (const sm of samples) {
      const age = Math.max(0, newest - sm.ts);
      const w = Math.exp(-age / decayMs) / (Math.max(sm.accuracy, 1) ** 2);
      sr += w * ((sm.x - x) ** 2 + (sm.y - y) ** 2);
    }
    const spreadM = Math.sqrt(sr / sw);
    const estAcc = samples.length >= 3
      ? Math.min(bestAcc, Math.max(2 * Math.sqrt(1 / sw), spreadM / Math.sqrt(samples.length)))
      : bestAcc;
    const { lat, lon } = toLatLon(x, y);
    return {
      lat, lon, x, y,
      accuracy: estAcc,
      sensorAccuracy: bestAcc,
      samples: samples.length,
      spanMs: newest - samples[0].ts,
      spreadM,
      estimated: samples.length >= 3,
    };
  }

  function add(sample) {
    const lat = Number(sample?.lat), lon = Number(sample?.lon);
    const acc = Number(sample?.accuracy);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return estimate();
    const accuracy = Number.isFinite(acc) && acc > 0 ? acc : 50;
    const ts = Number(sample?.ts) > 0 ? Number(sample.ts) : Date.now();
    const speed = Number(sample?.speed);
    if (!origin) origin = { lat, lon };
    const { x, y } = toXY(lat, lon);
    const cur = estimate();
    if (cur) {
      const dist = Math.hypot(x - cur.x, y - cur.y);
      const jumpLimit = Math.max(25, 3.5 * Math.hypot(accuracy, cur.sensorAccuracy));
      const moving = Number.isFinite(speed) && speed > 2.5 && dist > Math.max(15, 2 * accuracy);
      if (dist > jumpLimit || moving) {
        // Lonjakan jauh: outlier tunggal ditolak; dua sampel
        // berurutan yang konsisten di tempat baru = perangkat
        // berpindah, jendela direset ke tempat baru.
        if (pendingJump && Math.hypot(x - pendingJump.x, y - pendingJump.y) <= Math.max(15, 2 * accuracy)) {
          origin = { lat, lon };
          samples = [];
          pendingJump = null;
          const fresh = toXY(lat, lon);
          samples.push({ ...fresh, accuracy, ts });
          return estimate();
        }
        pendingJump = { x, y };
        return cur;
      }
    }
    pendingJump = null;
    samples.push({ x, y, accuracy, ts });
    samples = samples.filter((sm) => ts - sm.ts <= windowMs).slice(-90);
    return estimate();
  }

  return {
    add,
    estimate,
    reset() { origin = null; samples = []; pendingJump = null; },
  };
}

// Snap titik jemput ke titik jalan hasil reverse geocode TomTom
// HANYA bila aman: hasil geocode asli berlabel jalan dan titik
// jalannya <=20 m dari estimasi GPS. Lebih jauh dari itu titik
// GPS dipertahankan apa adanya (driver berhenti di titik yang
// customer lihat, bukan titik alamat karangan).
export function snapToRoadPoint(estimate, place, maxM = 20) {
  if (!estimate || !place?.geocoded || !place.street) return null;
  const lat = Number(place.lat), lon = Number(place.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const dist = distanceMeters(
    { lat: estimate.lat, lon: estimate.lon },
    { lat, lon }
  );
  return dist <= maxM ? { lat, lon, distM: dist } : null;
}

// --- Stabilisasi tampilan titik jemput (Diioskyy 1 Jan 2027
// 20:36 WIB: pin "masih jumping-jumping", chip ±7 m). Penyebab:
// penyempurnaan berlanjut mengirim estimasi tiap sampel bergeser
// >0,5 m / akurasi berubah >0,3 m, layar jemput menjawab tiap
// kiriman dengan flyTo kamera 600 ms, lingkaran akurasi + titik
// posisi digambar ulang, chip ceil berkedip naik-turun, dan snap
// jalan hanya diterapkan di hasil akhir sehingga titik melompat
// ke jalan lalu kembali ke estimasi mentah saat refine mulai.
// Perbaikannya deadband + throttle + hysteresis di bawah ini:
// estimasi terbaik tetap dihitung di belakang layar (akurasi
// <=4 m tetap dikejar), yang TERLIHAT hanya bergerak bila
// pergeserannya berarti, sekali, dengan animasi halus.

// Titik tampilan: pergeseran estimasi < deadbandM dari titik yang
// sedang tampil ditahan (pin/kamera diam); pergeseran berarti
// diterima paling cepat tiap minIntervalMs (kecuali lompatan
// besar >= bigJumpM, mis. koreksi fix kasar awal, langsung
// diterima). Titik yang ditahan tidak hilang: begitu estimasi
// bergeser >= deadband dari titik tampil dan jeda lewat, titik
// tampil meluncur sekali ke estimasi terbaru.
export function createPointDisplayStabilizer(opts = null) {
  const deadbandM = Number(opts?.deadbandM) > 0 ? Number(opts.deadbandM) : 4;
  const minIntervalMs = Number(opts?.minIntervalMs) >= 0 ? Number(opts.minIntervalMs) : 2500;
  const bigJumpM = Number(opts?.bigJumpM) > 0 ? Number(opts.bigJumpM) : 25;
  let shown = null;
  let lastMoveAt = 0;
  return {
    push(point, ts = Date.now(), force = false) {
      const lat = Number(point?.lat), lon = Number(point?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return shown ? { ...shown, moved: false, held: true, distM: 0 } : null;
      }
      if (!shown || force) {
        shown = { lat, lon };
        lastMoveAt = ts;
        return { ...shown, moved: true, held: false, distM: 0 };
      }
      const distM = distanceMeters(shown, { lat, lon });
      if (distM < deadbandM) return { ...shown, moved: false, held: true, distM };
      if (distM < bigJumpM && ts - lastMoveAt < minIntervalMs) {
        return { ...shown, moved: false, held: true, distM };
      }
      shown = { lat, lon };
      lastMoveAt = ts;
      return { ...shown, moved: true, held: false, distM };
    },
    current() { return shown ? { ...shown } : null; },
    reset() { shown = null; lastMoveAt = 0; },
  };
}

// Angka chip akurasi: hysteresis band 0,5 m + persistensi 2 sampel
// supaya tidak berkedip 6<->7<->8 tiap sampel, tetap jujur:
// tidak pernah menampilkan <=4 m bila akurasi asli >4 m (batas
// target langsung ditampilkan apa adanya), perubahan besar
// (>=3 m) langsung tampil, sisanya hanya berubah bila akurasi
// asli melewati batas angka tampil sejauh band dan bertahan.
export function createAccuracyDisplayStabilizer(opts = null) {
  const bandM = Number(opts?.bandM) >= 0 ? Number(opts.bandM) : 0.5;
  const persist = Number(opts?.persist) > 0 ? Number(opts.persist) : 2;
  let shown = null;
  let pending = null;
  let pendingCount = 0;
  const accept = (cand) => { shown = cand; pending = null; pendingCount = 0; return shown; };
  return {
    push(rawAcc) {
      const raw = Number(rawAcc);
      if (!Number.isFinite(raw) || raw <= 0) return shown;
      const cand = Math.ceil(raw);
      if (shown == null) return accept(cand);
      if (cand === shown) { pending = null; pendingCount = 0; return shown; }
      // Batas target 4 m tidak boleh dipalsukan/ditahan.
      if (shown <= 4 && raw > 4) return accept(cand);
      if (Math.abs(cand - shown) >= 3) return accept(cand);
      // Turun ke <=4 m cukup akurasi asli <=4 m (tetap harus
      // bertahan 2 sampel), selain itu harus melewati band.
      const beyond = cand > shown
        ? raw > shown + bandM
        : cand <= 4 ? raw <= 4 : raw <= shown - 1 - bandM;
      if (!beyond) { pending = null; pendingCount = 0; return shown; }
      if (pending === cand) pendingCount += 1;
      else { pending = cand; pendingCount = 1; }
      return pendingCount >= persist ? accept(cand) : shown;
    },
    value() { return shown; },
    reset() { shown = null; pending = null; pendingCount = 0; },
  };
}

// Snap jalan lengket (hysteresis): masuk snap hanya bila titik
// jalan <= enterM (20 m, aturan lama), tetapi sekali snap
// diterapkan titik jalan yang SAMA dipertahankan selama estimasi
// masih dalam exitM (28 m) darinya — tidak bolak-balik antara
// titik jalan dan estimasi mentah tiap sampel/hasil akhir.
// Estimasi bergeser berarti (> exitM) melepas snap dan menilai
// ulang dari awal. peek() untuk kiriman live tanpa geocode baru.
export function createSnapStabilizer(opts = null) {
  const enterM = Number(opts?.enterM) > 0 ? Number(opts.enterM) : 20;
  const exitM = Number(opts?.exitM) > enterM ? Number(opts.exitM) : 28;
  const init = opts?.initial;
  let current = init && Number.isFinite(Number(init.lat)) && Number.isFinite(Number(init.lon))
    ? { lat: Number(init.lat), lon: Number(init.lon) } : null;
  const held = (estimate) => {
    if (!current || !estimate) return null;
    const distM = distanceMeters(
      { lat: estimate.lat, lon: estimate.lon }, current
    );
    return distM <= exitM ? { ...current, distM, sticky: true } : null;
  };
  return {
    peek(estimate) { return held(estimate); },
    push(estimate, place = null) {
      const sticky = held(estimate);
      if (sticky) return sticky;
      current = snapToRoadPoint(estimate, place, enterM);
      return current ? { ...current, sticky: false } : null;
    },
    current() { return current ? { ...current } : null; },
    reset() { current = null; },
  };
}

// Lokasi perangkat (bila diizinkan pengguna): geolokasi + balik geocoding
// supaya kolom jemput terisi otomatis dan jarak rute bisa dihitung
// TomTom tanpa menunggu pengguna mengetik jemput manual. Mengembalikan
// place { label, short, lat, lon } atau null bila ditolak/gagal.
export async function locateMe() {
  const res = await locatePrecise("Lokasi saya").catch(() => null);
  return res?.place ? { ...res.place, accuracy: res.accuracy } : null;
}

// Akuratkan lokasi jemput (Andrea 11 Des 2026 19:09 WIB: ikon
// keakuratan lokasi biar tidak salah titik jemput): GPS akurasi
// tinggi, tanpa cache (maximumAge 0), lalu balik geocoding untuk
// label alamatnya. Koordinat tempat = koordinat GPS persis (BUKAN
// titik alamat hasil geocoding, yang bisa bergeser dari posisi
// perangkat). Mengembalikan { place, accuracy } dengan accuracy
// meter asli dari coords.accuracy, atau { error } dengan error:
// "unsupported" | "denied" | "timeout" | "unavailable" — pemanggil
// menampilkan pesan jujur dan TIDAK mengubah titik jemput lama.
// Lokasi hanya dipakai untuk titik jemput order ini, tidak disimpan
// atau dikirim ke tempat baru.
export async function locatePrecise(fallbackLabel = "Lokasi saya", onFix = null, opts = null) {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return { error: "unsupported" };
  }
  // Fix pertama GPS sering masih kasar (puluhan–ratusan meter,
  // Andrea 19 Des 2026 titik jemput meleset jauh) lalu menajam
  // dalam beberapa detik. Ambil beberapa fix lewat watchPosition
  // dan pakai yang akurasinya TERBAIK: berhenti cepat bila sudah
  // <=15 m; fix cukup baik (<=50 m) ditunggu sampai 8 detik sejak
  // fix pertama; fix masih kasar (>50 m) JANGAN berhenti di situ —
  // lanjutkan watch sampai 20 detik sejak fix pertama (25 detik
  // bila belum ada fix sama sekali). onFix({lat,lon,accuracy})
  // dipanggil tiap fix terbaik membaik supaya UI bisa menggeser
  // titik jemput live selagi menajam, tanpa reverse geocode.
  // Opsi targetAccuracyM (T-Bike/T-Car, Diioskyy 1 Jan 2027:
  // maksimal 4 m supaya driver tidak salah alamat): jangan
  // berhenti di 15/50 m, terus cari fix terbaik sampai <=target
  // atau batas maxWaitMs sejak fix pertama (bawaan 30 detik).
  // Bila target tidak tercapai, fix TERBAIK apa adanya yang
  // dipakai — akurasi tidak pernah dipalsukan jadi target.
  const targetM = Number(opts?.targetAccuracyM) > 0 ? Number(opts.targetAccuracyM) : null;
  const maxWaitMs = Number(opts?.maxWaitMs) > 0 ? Number(opts.maxWaitMs) : (targetM ? 30000 : 20000);
  const hardMs = targetM ? maxWaitMs + 5000 : 25000;
  const result = await new Promise((resolve) => {
    let best = null;
    // Mode target (jemput T-Bike/T-Car): gabung semua sampel
    // segar lewat estimator multi-sampel, bukan satu fix terbaik.
    const estimator = targetM ? createGpsEstimator() : null;
    // Kiriman live distabilkan (deadband 4 m + jeda 2,5 dtk +
    // hysteresis chip): onFix hanya dipanggil bila titik tampil
    // benar-benar bergerak, angka chip tampil berubah, atau
    // status estimasi berubah — bukan tiap sampel GPS, supaya
    // pin/kamera tidak jumping mengikuti jitter estimasi.
    // lat/lon kiriman tetap estimasi terbaik; displayLat/Lon
    // titik yang boleh terlihat bergerak.
    const pointStab = createPointDisplayStabilizer();
    const accStab = createAccuracyDisplayStabilizer();
    let lastShownAcc = null;
    let lastEstimated = null;
    const emitFix = (fix) => {
      if (!onFix) return;
      const disp = pointStab.push({ lat: fix.lat, lon: fix.lon });
      const shownAcc = accStab.push(fix.accuracy);
      const estimated = Boolean(fix.estimated);
      if (disp && !disp.moved && shownAcc === lastShownAcc && estimated === lastEstimated) return;
      lastShownAcc = shownAcc;
      lastEstimated = estimated;
      try {
        onFix({
          ...fix,
          displayLat: disp ? disp.lat : fix.lat,
          displayLon: disp ? disp.lon : fix.lon,
          displayAccuracy: shownAcc,
        });
      } catch {}
    };
    let lastEstimate = null;
    let done = false;
    const startedAt = Date.now();
    const finish = (value) => {
      if (done) return;
      done = true;
      try { navigator.geolocation.clearWatch(watchId); } catch {}
      clearTimeout(hardTimer);
      clearTimeout(softTimer);
      clearTimeout(midTimer);
      resolve(value);
    };
    const finishBest = () => finish(
      lastEstimate ? { estimate: lastEstimate } : best ? { pos: best } : { err: { code: 3 } }
    );
    const hardTimer = setTimeout(finishBest, hardMs);
    let softTimer = null;
    let midTimer = null;
    let firstFixAt = null;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const acc = Number(pos.coords.accuracy);
        const improved = !best
          || (Number.isFinite(acc) && acc < Number(best.coords.accuracy));
        if (improved) best = pos;
        if (estimator) {
          const est = estimator.add({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: Number.isFinite(acc) ? acc : null,
            ts: pos.timestamp || Date.now(),
            speed: pos.coords.speed,
          });
          if (est) {
            lastEstimate = est;
            emitFix({
              lat: est.lat, lon: est.lon,
              accuracy: est.accuracy,
              sensorAccuracy: est.sensorAccuracy,
              estimated: est.estimated,
            });
          }
        } else if (improved) {
          emitFix({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: Number.isFinite(acc) ? acc : null,
          });
        }
        if (!firstFixAt) {
          firstFixAt = Date.now();
          // Batas luar sejak fix pertama: 20 detik, cukup untuk
          // GPS menajam dari fix kasar ratusan meter.
          softTimer = setTimeout(finishBest, maxWaitMs);
          if (!targetM) {
            // 8 detik sejak fix pertama: selesai hanya bila sudah
            // cukup baik (<=50 m); masih kasar -> lanjut ke 20 detik.
            midTimer = setTimeout(() => {
              if (Number(best?.coords.accuracy) <= 50) finish({ pos: best });
            }, 8000);
          }
        }
        const bestAcc = Number(best.coords.accuracy);
        const sinceFirst = Date.now() - firstFixAt;
        if (targetM) {
          const estReady = lastEstimate && lastEstimate.estimated
            && lastEstimate.samples >= 8 && lastEstimate.spanMs >= 8000
            && lastEstimate.accuracy <= targetM;
          if (Date.now() - startedAt >= 1200
            && ((Number.isFinite(bestAcc) && bestAcc <= targetM) || estReady)) {
            finishBest();
          }
        } else if (Number.isFinite(bestAcc) && bestAcc <= 15 && Date.now() - startedAt >= 1200) {
          finish({ pos: best });
        } else if (Number.isFinite(bestAcc) && bestAcc <= 50 && sinceFirst >= 8000) {
          // Sudah cukup baik dan jendela 8 detik lewat: selesai.
          // Bila masih >50 m, softTimer 20 detik yang mengakhiri.
          finish({ pos: best });
        }
      },
      (err) => {
        if (best || lastEstimate) finishBest();
        else if (err && err.code === 1) finish({ err });
        // timeout/unavailable sesaat: tetap menunggu fix sampai
        // batas keras, GPS kadang pulih sendiri.
      },
      { enableHighAccuracy: true, timeout: hardMs, maximumAge: 0 }
    );
  });
  if (!result.pos && !result.estimate) {
    const code = result.err && result.err.code;
    return { error: code === 1 ? "denied" : code === 3 ? "timeout" : "unavailable" };
  }
  const est = result.estimate || null;
  const latitude = est ? est.lat : result.pos.coords.latitude;
  const longitude = est ? est.lon : result.pos.coords.longitude;
  const accuracy = est ? est.accuracy : result.pos.coords.accuracy;
  const place = await reverseGeocode(latitude, longitude).catch(() => null);
  // Snap aman ke titik jalan TomTom (<=20 m, label jalan asli)
  // hanya di jalur target jemput; selain itu koordinat GPS persis.
  const snapped = targetM ? snapToRoadPoint({ lat: latitude, lon: longitude }, place) : null;
  return {
    place: {
      label: place ? place.label : fallbackLabel,
      short: place ? place.short : fallbackLabel,
      street: place ? place.street : null,
      geocoded: Boolean(place),
      lat: snapped ? snapped.lat : latitude,
      lon: snapped ? snapped.lon : longitude,
    },
    accuracy: Number.isFinite(accuracy) ? accuracy : null,
    sensorAccuracy: est ? est.sensorAccuracy : (Number.isFinite(accuracy) ? accuracy : null),
    estimated: Boolean(est?.estimated),
    snappedToRoad: Boolean(snapped),
    // Titik tampil hasil akhir = titik tempat itu sendiri; layar
    // jemput tetap menahan gerak kamera <5 m dan menganimasikan
    // sisanya sekali (ease), jadi snap akhir tidak melompat.
    displayLat: snapped ? snapped.lat : latitude,
    displayLon: snapped ? snapped.lon : longitude,
  };
}

// Pantau lokasi presisi realtime (header Beranda, Andrea 11 Des
// 2026 19:27 WIB): watchPosition akurasi tinggi; pemanggil yang
// mengatur ambang perpindahan/jeda reverse geocode supaya hemat
// baterai dan tidak spam TomTom. Mengembalikan fungsi berhenti;
// WAJIB dipanggil saat halaman ditinggalkan.
export function watchPrecise(onPos, onError, opts = null) {
  if (typeof navigator === "undefined" || !navigator.geolocation) return () => {};
  const maximumAge = Number.isFinite(Number(opts?.maximumAge)) ? Number(opts.maximumAge) : 5000;
  const id = navigator.geolocation.watchPosition(
    (pos) =>
      onPos({
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
        speed: pos.coords.speed,
        ts: pos.timestamp || Date.now(),
      }),
    (err) => onError && onError(err && err.code === 1 ? "denied" : "unavailable"),
    { enableHighAccuracy: true, timeout: 20000, maximumAge }
  );
  return () => navigator.geolocation.clearWatch(id);
}

// Penyempurnaan berlanjut titik jemput T-Bike/T-Car selama layar
// Set lokasi jemput terbuka (Diioskyy 1 Jan 2027): sesudah hasil
// awal locatePrecise, GPS segar (maximumAge 0) terus digabung
// estimator sampai akurasi sensor <=target, estimasi stabil
// <=target, atau batas total tercapai — lalu berhenti sendiri
// supaya baterai tidak terkuras. onEstimate({lat, lon, accuracy,
// sensorAccuracy, estimated, final}) dipanggil live; panggilan
// final menyertakan label hasil reverse geocode + snap aman
// <=20 m ke titik jalan bila ada. Mengembalikan fungsi berhenti;
// WAJIB dipanggil saat layar ditutup/titik jadi manual.
export function refinePickupEstimate(onEstimate, opts = null) {
  const targetM = Number(opts?.targetAccuracyM) > 0 ? Number(opts.targetAccuracyM) : 4;
  const maxMs = Number(opts?.maxMs) > 0 ? Number(opts.maxMs) : 60000;
  const estimator = createGpsEstimator();
  // Stabilisasi tampilan yang sama seperti locatePrecise +
  // snap lengket: seedSnap (titik jalan hasil akhir sebelumnya)
  // dipertahankan selama estimasi dalam 28 m darinya, jadi
  // titik tidak melompat balik ke estimasi mentah saat refine
  // mulai lalu melompat lagi ke jalan di hasil akhir.
  const pointStab = createPointDisplayStabilizer();
  const accStab = createAccuracyDisplayStabilizer();
  const snapStab = createSnapStabilizer({ initial: opts?.seedSnap || null });
  let lastShownAcc = null;
  let lastEstimated = null;
  if (opts?.seed && Number.isFinite(Number(opts.seed.lat))) {
    estimator.add({
      lat: Number(opts.seed.lat), lon: Number(opts.seed.lon),
      accuracy: Number(opts.seed.accuracy) || 15, ts: Date.now(),
    });
    pointStab.push({ lat: Number(opts.seed.lat), lon: Number(opts.seed.lon) });
    lastShownAcc = accStab.push(Number(opts.seed.accuracy) || null);
  }
  let stopped = false;
  const startedAt = Date.now();

  const emit = (est, final, place = null, snapped = null) => {
    if (!est || !onEstimate) return;
    const sticky = snapped || snapStab.peek(est);
    const point = sticky ? { lat: sticky.lat, lon: sticky.lon } : { lat: est.lat, lon: est.lon };
    const disp = pointStab.push(point, Date.now(), Boolean(final));
    const shownAcc = accStab.push(est.accuracy);
    const estimated = Boolean(est.estimated);
    if (!final && disp && !disp.moved && shownAcc === lastShownAcc && estimated === lastEstimated) return;
    lastShownAcc = shownAcc;
    lastEstimated = estimated;
    try {
      onEstimate({
        lat: point.lat,
        lon: point.lon,
        displayLat: disp ? disp.lat : point.lat,
        displayLon: disp ? disp.lon : point.lon,
        displayAccuracy: shownAcc,
        accuracy: est.accuracy,
        sensorAccuracy: est.sensorAccuracy,
        estimated,
        final: Boolean(final),
        label: place ? place.label : null,
        short: place ? place.short : null,
        snappedToRoad: Boolean(sticky),
      });
    } catch {}
  };

  const stopWatch = watchPrecise((pos) => {
    if (stopped) return;
    const est = estimator.add(pos);
    if (!est) return;
    emit(est, false);
    const sensorReady = est.sensorAccuracy <= targetM;
    const estReady = est.estimated && est.samples >= 8
      && est.spanMs >= 8000 && est.accuracy <= targetM;
    if (sensorReady || estReady) finish(est);
  }, null, { maximumAge: 0 });

  const timer = setTimeout(() => {
    const est = estimator.estimate();
    if (est) finish(est);
    else stop();
  }, maxMs);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    stopWatch();
  }

  async function finish(est) {
    if (stopped) return;
    stop();
    const place = await reverseGeocode(est.lat, est.lon).catch(() => null);
    // Snap lengket: titik jalan lama dipertahankan bila estimasi
    // masih dalam 28 m; snap baru hanya masuk pada <=20 m.
    const snapped = snapStab.push(est, place);
    emit(est, true, place, snapped);
  }

  return stop;
}

// Titik jemput presisi terakhir dari Beranda, disimpan di
// sessionStorage sesi ini saja supaya wizard memakai titik yang
// SAMA (bukan dua titik berbeda). Tidak dikirim ke server.
const PRECISE_PICKUP_KEY = "tinulung-precise-pickup";
export function savePrecisePickup(place, accuracy) {
  try {
    sessionStorage.setItem(
      PRECISE_PICKUP_KEY,
      JSON.stringify({ ...place, accuracy, ts: Date.now() })
    );
  } catch {}
}
export function readPrecisePickup(maxAgeMs = 5 * 60 * 1000) {
  try {
    const raw = sessionStorage.getItem(PRECISE_PICKUP_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lon)) return null;
    if (Date.now() - (p.ts || 0) > maxAgeMs) return null;
    return p;
  } catch {
    return null;
  }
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
