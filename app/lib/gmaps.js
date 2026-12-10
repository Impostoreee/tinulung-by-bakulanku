// Peta Tinulung memakai Google Maps (Maps JavaScript API).
// - Tampilan peta: Maps JavaScript API (client, key browser).
// - Saran alamat: Places API (New) — AutocompleteSuggestion dengan
//   session token; satu sesi = banyak ketikan + satu fetchFields
//   saat saran dipilih (kuota autocomplete tidak terbuang).
// - Alamat ↔ koordinat: Geocoding API (Geocoder JS API).
// - Jarak & rute jalan: Routes API (Route.computeRoutes, Essentials)
//   — JANGAN pakai DirectionsService/Directions API (legacy, tidak
//   bisa diaktifkan di project Google Cloud baru sejak Okt 2026).
//
// API key DIBACA dari env NEXT_PUBLIC_GOOGLE_MAPS_API_KEY (client).
// Semua panggilan Google dilakukan dari browser (pola yang sama
// seperti OSM dulu) — TIDAK ADA panggilan peta dari server: tarif
// memakai distance_km yang dihitung klien dan dikirim saat buat
// order, jadi TIDAK BUTUH key server-only. Bila suatu hari ada
// pemanggilan rute/geocode dari server, pakai key terpisah yang
// dibatasi IP server (GOOGLE_MAPS_API_KEY_SERVER) — jangan pernah
// memakai key browser di server, dan jangan pernah menaruh key
// apa pun di kode/repo/contoh.
//
// Bila key belum diset: isMapsConfigured() false — komponen peta
// menampilkan pesan ramah (bukan blank/crash), saran alamat
// dimatikan diam-diam, dan alamat tetap bisa diketik manual;
// routeBetween() mengembalikan null seperti saat rute lama gagal dulu
// (pemanggil sudah menangani null: tarif kembali ke jarak contoh).

export const MADIUN_CENTER = { lat: -7.6298, lon: 111.5239 };
export const MADIUN_ZOOM = 12;

// Kotak wilayah Karesidenan Madiun untuk membiasakan saran alamat:
// radius ~60 km dari pusat Madiun (bias, bukan batas keras — hasil
// di luar wilayah tetap bisa muncul bila lebih relevan).
const MADIUN_BIAS_RADIUS_M = 60000;

export function mapsApiKey() {
  return (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();
}

export function isMapsConfigured() {
  return mapsApiKey().length > 0;
}

const BOOTSTRAP_URL = () =>
  `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(mapsApiKey())}` +
  `&loading=async&libraries=maps,places,routes,geocoding&language=id`;

// Muat script bootstrap Google Maps sekali saja, lalu dipakai ulang
// oleh semua peta/saran/rute. Menolak bila key belum diset ("NO_KEY")
// atau script gagal dimuat. Bahasa peta mengikuti bootstrap (id).
export function loadGoogleMaps() {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (!isMapsConfigured()) return Promise.reject(new Error("NO_KEY"));
  if (window.google && window.google.maps && window.google.maps.importLibrary) {
    return Promise.resolve(window.google.maps);
  }
  if (window.__tinulungGmaps) return window.__tinulungGmaps;
  window.__tinulungGmaps = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src^="https://maps.googleapis.com/maps/api/js"]');
    if (existing) {
      // Script sudah ada tapi importLibrary belum siap: tunggu sebentar.
      let tries = 0;
      const tick = () => {
        if (window.google && window.google.maps && window.google.maps.importLibrary) {
          resolve(window.google.maps);
        } else if (++tries > 40) {
          reject(new Error("Google Maps gagal dimuat"));
        } else {
          setTimeout(tick, 50);
        }
      };
      tick();
      return;
    }
    const script = document.createElement("script");
    script.src = BOOTSTRAP_URL();
    script.async = true;
    script.onload = () => {
      if (window.google && window.google.maps && window.google.maps.importLibrary) {
        resolve(window.google.maps);
      } else {
        reject(new Error("Google Maps gagal dimuat"));
      }
    };
    script.onerror = () => reject(new Error("Google Maps gagal dimuat"));
    document.head.appendChild(script);
  });
  return window.__tinulungGmaps;
}

async function importLib(name) {
  const maps = await loadGoogleMaps();
  return maps.importLibrary(name);
}

function toPair(loc) {
  if (!loc) return null;
  if (typeof loc.lat === "function") return { lat: loc.lat(), lon: loc.lng() };
  if (typeof loc.lat === "number") return { lat: loc.lat, lon: loc.lng ?? loc.lon };
  return null;
}

function shortLabel(text) {
  return (text || "").split(",").slice(0, 2).join(",").trim();
}

// ---- Saran alamat (Places API New, session token) ----

// Buat token sesi baru untuk satu rangkaian ketikan. Token dibuat
// per kolom/per rangkaian ketikan; sesi berakhir saat saran dipilih
// (fetchFields), setelah itu pemanggil WAJIB membuat token baru.
// Mengembalikan null bila peta belum dikonfigurasi.
export async function newAutocompleteSessionToken() {
  if (!isMapsConfigured()) return null;
  try {
    const { AutocompleteSessionToken } = await importLib("places");
    return new AutocompleteSessionToken();
  } catch {
    return null;
  }
}

// Cari alamat (debounce di pemanggil, 500 ms seperti dulu).
// Mengembalikan [{ placeId, label, short, prediction }] — prediction
// adalah objek PlacePrediction (untuk fetchPlaceDetails saat dipilih).
// Tanpa key / gagal: [] (pemanggil diam saja, ketik manual tetap jalan).
export async function fetchPlaceSuggestions(query, sessionToken) {
  const q = (query || "").trim();
  if (q.length < 3 || !isMapsConfigured()) return [];
  try {
    const { AutocompleteSuggestion } = await importLib("places");
    const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: q,
      sessionToken: sessionToken || undefined,
      language: "id",
      region: "id",
      locationBias: {
        center: { lat: MADIUN_CENTER.lat, lng: MADIUN_CENTER.lon },
        radius: MADIUN_BIAS_RADIUS_M,
      },
    });
    return (suggestions || [])
      .map((s) => s.placePrediction)
      .filter(Boolean)
      .slice(0, 5)
      .map((p) => {
        const main = p.structuredFormat?.mainText?.text || p.text?.text || "";
        const secondary = p.structuredFormat?.secondaryText?.text || "";
        const label = secondary ? `${main}, ${secondary}` : main;
        return {
          placeId: p.placeId,
          label,
          short: main || shortLabel(label),
          prediction: p,
        };
      });
  } catch {
    return [];
  }
}

// Ambil detail tempat yang dipilih dari saran: koordinat + alamat.
// Memanggil fetchFields MENGAKHIRI sesi autocomplete (token tidak
// berlaku lagi). Mengembalikan { label, short, lat, lon } atau null.
export async function fetchPlaceDetails(suggestion) {
  const prediction = suggestion && suggestion.prediction;
  if (!prediction) return null;
  try {
    const place = prediction.toPlace();
    await place.fetchFields({ fields: ["location", "displayName", "formattedAddress"] });
    const pair = toPair(place.location);
    if (!pair) return null;
    const label = place.formattedAddress || place.displayName || suggestion.label || "";
    return { label, short: shortLabel(label) || suggestion.short || label, lat: pair.lat, lon: pair.lon };
  } catch {
    return null;
  }
}

// Cari alamat TANPA session token (dipakai bila pemanggil tidak
// mengelola sesi, mis. sekali cari). Bentuk hasil sama seperti
// fetchPlaceSuggestions — tetap butuh fetchPlaceDetails untuk koordinat.
export async function geocodeAddress(query) {
  return fetchPlaceSuggestions(query, null);
}

// ---- Geocoding balik (Geocoding API) ----

// Alamat terdekat dari satu titik peta (untuk "Pilih dari peta").
// Mengembalikan { label, short, lat, lon } atau null.
export async function reverseGeocode(lat, lon) {
  if (!isMapsConfigured()) return null;
  try {
    const { Geocoder } = await importLib("geocoding");
    const geocoder = new Geocoder();
    const { results } = await geocoder.geocode({ location: { lat, lng: lon }, language: "id" });
    const first = results && results[0];
    if (!first || !first.formatted_address) return null;
    return {
      label: first.formatted_address,
      short: shortLabel(first.formatted_address),
      lat,
      lon,
    };
  } catch {
    return null;
  }
}

// ---- Rute (Routes API, Essentials) ----

// Dekode encoded polyline Google (fallback bila Route.path kosong).
function decodePolyline(encoded) {
  const coords = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;
    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;
    coords.push([lat / 1e5, lng / 1e5]);
  }
  return coords;
}

// Jarak & rute jalan antar dua titik (driving). Mengembalikan
// { km (1 desimal), minutes, geometry: [[lat, lon], ...] } atau null
// bila gagal. Interface SAMA seperti routeBetween lama dulu supaya
// rumus tarif tidak berubah: hanya km + menit yang dipakai tarif.
// Batas waktu 12 detik seperti dulu.
export async function routeBetween(from, to) {
  if (!isMapsConfigured()) return null;
  const work = (async () => {
    const { Route } = await importLib("routes");
    const { routes } = await Route.computeRoutes({
      origin: { lat: from.lat, lng: from.lon },
      destination: { lat: to.lat, lng: to.lon },
      travelMode: "DRIVING",
      fields: ["path", "polyline", "distanceMeters", "durationMillis"],
    });
    const route = routes && routes[0];
    if (!route || typeof route.distanceMeters !== "number") return null;
    const km = Math.max(1, Math.round((route.distanceMeters / 1000) * 10) / 10);
    const minutes = Math.round((route.durationMillis || 0) / 60000);
    let geometry = (route.path || []).map((p) => {
      const pair = toPair(p);
      return pair ? [pair.lat, pair.lon] : null;
    }).filter(Boolean);
    if (geometry.length < 2 && route.polyline && route.polyline.encodedPolyline) {
      geometry = decodePolyline(route.polyline.encodedPolyline);
    }
    return { km, minutes, geometry };
  })();
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 12000));
  try {
    return await Promise.race([work, timeout]);
  } catch {
    return null;
  }
}

// Lokasi perangkat (bila diizinkan pengguna): geolokasi + geocoding
// balik supaya kolom jemput terisi otomatis dan jarak rute bisa
// dihitung tanpa menunggu pengguna mengetik jemput manual.
// Mengembalikan place { label, short, lat, lon } atau null bila
// ditolak/gagal.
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

// Tautan "Buka Rute" ke Google Maps (bila koordinat diketahui),
// kalau tidak, ke peta Madiun Raya.
export function googleMapsDirectionsUrl(from, to) {
  if (from && to) {
    return `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lon}&destination=${to.lat},${to.lon}&travelmode=driving`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${MADIUN_CENTER.lat},${MADIUN_CENTER.lon}`;
}

// Gaya peta gelap (styled map klasik, tanpa Map ID) untuk tombol
// Gelap/Terang di panel peta. Warna dasar gelap; garis rute biru
// Tinulung tetap terbaca di atasnya.
export const GOOGLE_MAP_DARK_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#1d2c4d" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8ec3b9" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#1a3646" }] },
  { featureType: "administrative.country", elementType: "geometry.stroke", stylers: [{ color: "#4b6878" }] },
  { featureType: "administrative.land_parcel", elementType: "labels.text.fill", stylers: [{ color: "#64779e" }] },
  { featureType: "administrative.province", elementType: "geometry.stroke", stylers: [{ color: "#4b6878" }] },
  { featureType: "landscape.man_made", elementType: "geometry.stroke", stylers: [{ color: "#334e87" }] },
  { featureType: "landscape.natural", elementType: "geometry", stylers: [{ color: "#023e58" }] },
  { featureType: "poi", elementType: "geometry", stylers: [{ color: "#283d6a" }] },
  { featureType: "poi", elementType: "labels.text.fill", stylers: [{ color: "#6f9ba5" }] },
  { featureType: "poi", elementType: "labels.text.stroke", stylers: [{ color: "#1d2c4d" }] },
  { featureType: "poi.park", elementType: "geometry.fill", stylers: [{ color: "#023e58" }] },
  { featureType: "poi.park", elementType: "labels.text.fill", stylers: [{ color: "#3c7680" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#304a7d" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#255763" }] },
  { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: "#98a5be" }] },
  { featureType: "road", elementType: "labels.text.stroke", stylers: [{ color: "#1d2c4d" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#2c6675" }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#255763" }] },
  { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#b0d5d6" }] },
  { featureType: "road.highway", elementType: "labels.text.stroke", stylers: [{ color: "#023e58" }] },
  { featureType: "transit", elementType: "labels.text.fill", stylers: [{ color: "#98a5be" }] },
  { featureType: "transit", elementType: "labels.text.stroke", stylers: [{ color: "#1d2c4d" }] },
  { featureType: "transit.line", elementType: "geometry.fill", stylers: [{ color: "#283d6a" }] },
  { featureType: "transit.station", elementType: "geometry", stylers: [{ color: "#3a4762" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0e1626" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#4e6d70" }] },
];
