"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AddressInput from "./AddressInput";
import ServiceIcon, { PastelServiceIcon } from "./ServiceIcon";
import { fetchSavedPlaces } from "./savedPlaces";
import { getSession, getAccount, getBalance, setBalance as cacheBalance, syncSessionFromServer } from "../lib/dashboard";
import { useLanguage } from "./LanguageProvider";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { rupiah } from "../lib/services-public";
import { useFareQuotes, quoteKey } from "../lib/fare-quote-client";
import { PROMOS } from "../lib/promos";
import {
  locatePrecise,
  watchPrecise,
  reverseGeocode,
  distanceMeters,
  savePrecisePickup,
  readPrecisePickup,
} from "../lib/tomtom";

// Label "ongkir mulai" kartu merchant: total fare-quote server
// T-Food pada 0 km (= tarif minimum yang berlaku, mengikuti tarif
// DB admin) — konstanta tarif tidak lagi ada di klien (temuan
// audit 8). Selama quote belum datang, angka tidak ditampilkan
// (bukan angka tebakan).
// Banner promo: voucher ASLI pertama (Diskon Rp5.000) dari data
// voucher app/lib/promos.js — bukan teks karangan.
const PROMO = PROMOS.find((p) => p.id === "diskon-5000") || PROMOS[0];

// Kuota TomTom label lokasi (inspeksi 13): reverse geocode saat
// bergerak paling sering sekali per 60 detik DAN hanya bila sudah
// berpindah >150 m dari titik geocode terakhir (sebelumnya
// 20 detik/75 m — terlalu boros kuota untuk label jalan). Ketuk
// label tetap memperbarui, tapi paling sering sekali per 20 detik
// supaya ketukan berulang tidak menembak reverse geocode terus.
export const GEOCODE_MIN_INTERVAL_MS = 60000;
export const GEOCODE_MIN_DISTANCE_M = 150;
export const LOCATION_TAP_MIN_INTERVAL_MS = 20000;

// Koordinat dari API bisa berupa string: kolom numeric Postgres
// (destination_lat/lng, lat/lng alamat tersimpan) diserialisasi pg
// sebagai string, jadi Number.isFinite("−7.6298") selalu false dan
// tujuan terakhir tidak pernah tampil (inspeksi 11). Parse dulu
// dengan Number(), lalu saring NaN di luar rentang sah. null/""
// harus jadi NaN (Number(null) dan Number("") sama-sama 0 — titik
// 0,0 bukan lokasi asli pelanggan).
export function parseCoordinate(value, min, max) {
  if (value === null || value === undefined || value === "") return NaN;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : NaN;
}
export function parseLat(value) {
  return parseCoordinate(value, -90, 90);
}
export function parseLng(value) {
  return parseCoordinate(value, -180, 180);
}

// Grid layanan 4×2 (Figma 11 Des 2026): ikon pastel per layanan,
// semua menaut ke tujuan nyata yang sudah ada.
const SERVICE_GRID = [
  { key: "bike", label: "T-Bike", icon: "motor", tone: "blue", href: "/t-bike", aria: "home.bookBike" },
  { key: "car", label: "T-Car", icon: "car", tone: "sky", href: "/t-bike?tab=car", aria: "home.bookCar" },
  { key: "delivere", label: "T-Delivere", icon: "box", tone: "violet", href: "/t-delivere", aria: "home.bookDelivere" },
  { key: "food", label: "T-Food", icon: "food", tone: "peach", href: "/t-food", aria: "home.bookFood" },
  { key: "mart", label: "T-Mart", icon: "store", tone: "teal", href: "/pesan-cepat?service=tmart", aria: "home.bookMart" },
  { key: "shop", label: "T-Shop", icon: "bag", tone: "pink", href: "/pesan-cepat?service=tshop", aria: "home.bookShop" },
  { key: "promo", labelKey: "home.promoTile", icon: "percent", tone: "yellow", href: "/dashboard/promo", aria: "home.promoTile" },
  { key: "more", labelKey: "home.more", icon: "grid", tone: "gray", href: "/dashboard/layanan", aria: "home.more" },
];

// Beranda gaya Figma (penyelarasan 11 Des 2026, Kelompok A —
// persetujuan Andrea 17:37 WIB; yang ditiru komposisi/gaya desain,
// identitas gradasi biru Tinulung tetap, tanpa aset/merek lain,
// tanpa angka karangan):
//   1. header gradasi biru: sapaan (nama sesi lokal bila masuk) +
//      lokasi + avatar (inisial, pola pf-avatar) + pill pencarian
//      putih. Pill TETAP AddressInput yang ada (saran TomTom +
//      alamat tersimpan -> /pesan-cepat dengan tujuan terisi;
//      Enter -> /pesan-cepat) — tidak ada mesin pencarian baru.
//   2. kartu saldo tumpang tindih di bawah header: "Saldo
//      Tinulung" + saldo ASLI (GET /wallet, pola Dompet: gagal ->
//      saldo perangkat + catatan jujur; belum masuk -> ajakan
//      masuk) + Poin ASLI (GET /points, pola Dompet/Profil: gagal
//      -> tidak menampilkan angka) + aksi Bayar / Top Up / Poin
//      ke bagian Dompet yang sesuai.
//   3. grid layanan 4 kolom × 2 baris ikon pastel.
//   4. bar Poin Tinulung (Kelompok B Beranda, 11 Des 2026):
//      poin ASLI yang sama seperti kartu saldo (GET /points);
//      belum masuk / API gagal -> bar TIDAK tampil (tanpa angka
//      contoh). Ketuk -> /dashboard/dompet#tukar-poin. Aturan
//      tukar 100 Poin = Rp1.000 sesuai Dompet (nyata).
//   5. Akses Cepat (Kelompok B): baris alamat tersimpan ASLI
//      (GET /places, data yang sama seperti saran pill) +
//      tujuan terakhir ASLI (GET /rides/history, pola Aktivitas;
//      field destination_address/lat/lng). Ketuk baris membuka
//      wizard /pesan-cepat dengan tujuan terisi (goWithDest,
//      pola pill). Masuk tapi keduanya kosong -> keadaan kosong
//      jujur + ajakan tambah alamat (/dashboard/alamat); tamu ->
//      bagian disembunyikan. Tidak ada alamat karangan.
//   6. banner promo gradasi biru dari voucher asli (PROMOS).
//   7. "Jelajahi T-Food" HANYA bila GET /food/merchants
//      mengembalikan merchant aktif (publik: APPROVED + aktif);
//      kosong/gagal -> bagian ini tidak tampil sama sekali.
// Menu bawah floating yang ada tetap (BottomNav di AppShell).
export default function BerandaHome() {
  const router = useRouter();
  const { lang, t } = useLanguage();

  // Prefetch rute layanan utama saat idle (performa 12 Des 2026):
  // ketuk ubin terasa langsung karena JS/CSS rute tujuan sudah
  // disiapkan. Dilewati pada mode hemat data / jaringan 2G.
  useEffect(() => {
    const conn = navigator.connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || "")) return undefined;
    const routes = ["/t-bike", "/t-food", "/t-delivere", "/pesan-cepat"];
    const run = () => routes.forEach((r) => router.prefetch(r));
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 3000 });
      return () => window.cancelIdleCallback?.(id);
    }
    const id = setTimeout(run, 1500);
    return () => clearTimeout(id);
  }, [router]);

  // --- Sapaan + avatar: nama dari sesi lokal/akun perangkat yang
  // sudah ada (pola Profil); belum masuk -> sapaan umum. ---
  const { quotes: foodQuotes } = useFareQuotes([{ service: "tfood", km: 0 }]);
  const foodQuote = foodQuotes.get(quoteKey("tfood", 0));
  const foodFrom = foodQuote?.available ? foodQuote.total : null;
  const [firstName, setFirstName] = useState("");
  const [greetingKey, setGreetingKey] = useState("home.greetMorning");
  // Sesi belum pasti: sapaan skeleton, BUKAN sapaan tamu yang lalu
  // berubah jadi nama (video 20:22 WIB). Cache tampilan dibaca di
  // useLayoutEffect (sebelum paint pertama sesudah hidrasi)
  // sehingga pengguna masuk langsung melihat namanya sendiri;
  // cache kosong tapi cookie sah -> tunggu sinkronisasi server
  // (berbagi permintaan dengan AppShell) sebelum memutuskan tamu.
  const [sessionKnown, setSessionKnown] = useState(false);
  useLayoutEffect(() => {
    const h = new Date().getHours();
    setGreetingKey(
      h < 4 ? "home.greetNight" : h < 11 ? "home.greetMorning" : h < 15 ? "home.greetAfternoon" : h < 19 ? "home.greetEvening" : "home.greetNight"
    );
    const readName = () => {
      const name = getAccount()?.name || getSession()?.name || "";
      const first = String(name).trim().split(/\s+/)[0] || "";
      if (first) setFirstName(first);
      return first;
    };
    if (readName() || getSession()) {
      setSessionKnown(true);
      return undefined;
    }
    let cancelled = false;
    syncSessionFromServer().then(() => {
      if (cancelled) return;
      readName();
      setSessionKnown(true);
    }).catch(() => { if (!cancelled) setSessionKnown(true); });
    const onChanged = () => { if (readName()) setSessionKnown(true); };
    window.addEventListener("tinulung-session-changed", onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("tinulung-session-changed", onChanged);
    };
  }, []);

  // --- Lokasi header: nama jalan ASLI perangkat (Andrea 11 Des
  // 2026 19:27 WIB — bukan "Lokasi saya" saja). GPS presisi
  // (locatePrecise, jalur yang sama seperti tombol akuratkan
  // lokasi wizard) + reverse geocode TomTom -> "Jl. Anggrek
  // No. 70". Realtime secukupnya + hemat kuota TomTom (inspeksi
  // 13): watchPosition, label hanya diperbarui bila berpindah
  // >150 m DAN jeda reverse geocode >=60 detik; bila sudah jauh
  // tapi jeda belum lewat, satu geocode dijadwalkan tepat saat
  // jeda berakhir memakai posisi terakhir (label tetap menyusul
  // walau perangkat berhenti bergerak). Ketuk label memperbarui
  // sekarang juga, paling sering sekali per 20 detik. Titik
  // presisi disimpan sessionStorage supaya wizard memakai titik
  // jemput yang sama (format cache tidak berubah).
  // Cleanup anti-bocor (inspeksi 12): flag mountedRef dimatikan
  // PERTAMA saat unmount, lalu watch + timer geocode dibersihkan;
  // hasil async (locatePrecise/reverseGeocode) yang tiba setelah
  // halaman ditinggalkan dibuang — pemantauan tidak pernah mulai
  // sesudah Beranda ditinggalkan.
  // Keadaan jujur: "locating" -> "Mencari lokasi…"; izin belum
  // diminta/ditolak/GPS gagal -> "Lokasi saya", ketuk = coba
  // lagi. Nama jalan tidak pernah dikarang. ---
  const [locState, setLocState] = useState("idle"); // locating|ok|idle|error
  const [locationLabel, setLocationLabel] = useState("");
  // Label jalan terakhir dari cache titik presisi tampil sejak
  // paint pertama; tanpa cache tampil "Lokasi saya" yang stabil
  // — tidak ada teks "Mencari lokasi…" yang berubah-ubah.
  useLayoutEffect(() => {
    const cached = readPrecisePickup(24 * 60 * 60 * 1000);
    const label = cached?.street || (cached?.geocoded ? cached.short : "");
    if (label) {
      hasLabelRef.current = true;
      setLocationLabel(label);
      setLocState("ok");
      if (Number.isFinite(Number(cached.accuracy))) setLocAccuracy(Number(cached.accuracy));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [locAccuracy, setLocAccuracy] = useState(null);
  const stopWatchRef = useRef(null);
  const lastGeocodeRef = useRef(null); // {lat, lon, ts}
  const hasLabelRef = useRef(false);
  const mountedRef = useRef(true);
  const refreshInFlightRef = useRef(false);
  const lastRefreshAttemptRef = useRef(0);
  const geocodeInFlightRef = useRef(false);
  const geocodeTimerRef = useRef(null);
  const latestPosRef = useRef(null);

  function applyPlace(place, accuracy) {
    if (!mountedRef.current) return;
    const label = place.street || (place.geocoded ? place.short : "");
    savePrecisePickup(place, accuracy);
    setLocAccuracy(accuracy);
    if (label) {
      hasLabelRef.current = true;
      setLocationLabel(label);
      setLocState("ok");
    } else if (!hasLabelRef.current) {
      // GPS dapat titik tapi TomTom tidak memberi nama jalan:
      // jujur "Lokasi saya", titiknya tetap dipakai wizard.
      setLocState("error");
    }
  }

  // Satu reverse geocode dari watch/timer, dengan penjaga
  // in-flight + mounted supaya tidak dobel dan tidak menulis
  // label/cache setelah halaman ditinggalkan.
  async function geocodeWatchedPos(pos) {
    if (!mountedRef.current || geocodeInFlightRef.current) return;
    geocodeInFlightRef.current = true;
    lastGeocodeRef.current = { lat: pos.lat, lon: pos.lon, ts: Date.now() };
    try {
      const place = await reverseGeocode(pos.lat, pos.lon).catch(() => null);
      if (!mountedRef.current) return;
      applyPlace(
        place
          ? { ...place, lat: pos.lat, lon: pos.lon }
          : { label: "Lokasi saya", short: "Lokasi saya", street: null, geocoded: false, lat: pos.lat, lon: pos.lon },
        pos.accuracy
      );
    } finally {
      geocodeInFlightRef.current = false;
    }
  }

  function onWatchedPos(pos) {
    if (!mountedRef.current) return;
    latestPosRef.current = pos;
    const last = lastGeocodeRef.current;
    if (!last) {
      geocodeWatchedPos(pos);
      return;
    }
    if (distanceMeters(last, pos) <= GEOCODE_MIN_DISTANCE_M) return;
    const waitMs = last.ts + GEOCODE_MIN_INTERVAL_MS - Date.now();
    if (waitMs <= 0) {
      geocodeWatchedPos(pos);
      return;
    }
    // Sudah berpindah jauh tapi jeda kuota belum lewat: jadwalkan
    // SATU geocode saat jeda berakhir (posisi terakhir saat itu),
    // bukan menembak sekarang. Timer lama tidak ditumpuk.
    if (geocodeTimerRef.current) return;
    geocodeTimerRef.current = setTimeout(() => {
      geocodeTimerRef.current = null;
      if (!mountedRef.current) return;
      const latest = latestPosRef.current;
      const lastNow = lastGeocodeRef.current;
      if (!latest) return;
      if (lastNow && distanceMeters(lastNow, latest) <= GEOCODE_MIN_DISTANCE_M) return;
      geocodeWatchedPos(latest);
    }, waitMs);
  }

  function startWatch() {
    if (!mountedRef.current || stopWatchRef.current) return;
    stopWatchRef.current = watchPrecise(onWatchedPos, () => {
      if (mountedRef.current && !hasLabelRef.current) setLocState("error");
    });
  }

  async function refreshLocation() {
    if (!mountedRef.current || refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    lastRefreshAttemptRef.current = Date.now();
    setLocState((s) => (s === "ok" ? s : "locating"));
    try {
      const res = await locatePrecise(t("home.locationMine"));
      // Halaman sudah ditinggalkan selagi GPS bekerja: buang
      // hasil, JANGAN mulai watch (inspeksi 12).
      if (!mountedRef.current) return;
      if (res.place) {
        lastGeocodeRef.current = { lat: res.place.lat, lon: res.place.lon, ts: Date.now() };
        applyPlace(res.place, res.accuracy);
        startWatch();
      } else if (!hasLabelRef.current) {
        setLocState("error");
      }
    } finally {
      refreshInFlightRef.current = false;
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    async function begin() {
      // Izin sudah diberikan -> langsung presisi + pantau. Izin
      // belum diminta (prompt) -> jangan prompt otomatis, tampil
      // "Lokasi saya" dan ketuk untuk meminta. Ditolak -> sama.
      // Browser tanpa Permissions API (iOS Safari) -> coba sekali
      // saat Beranda dibuka sesuai permintaan Andrea; penolakan
      // tidak memblokir Beranda.
      let state = null;
      try {
        if (navigator.permissions?.query) {
          state = (await navigator.permissions.query({ name: "geolocation" })).state;
        }
      } catch {}
      if (cancelled || !mountedRef.current) return;
      if (state === "prompt" || state === "denied") {
        // Label jalan dari cache tetap tampil; status izin tidak
        // menurunkannya jadi "Lokasi saya".
        if (!hasLabelRef.current) setLocState(state === "denied" ? "error" : "idle");
        return;
      }
      refreshLocation();
    }
    begin();
    return () => {
      cancelled = true;
      // Matikan flag dulu: hasil async yang tiba sesudah ini
      // dibuang dan tidak bisa memulai watch/timer baru.
      mountedRef.current = false;
      if (geocodeTimerRef.current) {
        clearTimeout(geocodeTimerRef.current);
        geocodeTimerRef.current = null;
      }
      if (stopWatchRef.current) {
        stopWatchRef.current();
        stopWatchRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onLocationTap() {
    // Penjaga ketuk berulang (inspeksi 13): ketukan dalam 20 detik
    // sejak percobaan/geocode terakhir tidak menembak reverse
    // geocode lagi; lewat jeda itu ketuk memperbarui seperti biasa.
    const now = Date.now();
    const lastAttempt = Math.max(
      lastRefreshAttemptRef.current || 0,
      lastGeocodeRef.current?.ts || 0
    );
    if (refreshInFlightRef.current || now - lastAttempt < LOCATION_TAP_MIN_INTERVAL_MS) return;
    refreshLocation();
  }

  // --- Pill pencarian: tujuan (AddressInput yang ada) ---
  const [query, setQuery] = useState("");
  const [savedPlaces, setSavedPlaces] = useState([]);
  // Akses Cepat: penanda kedua sumber selesai dimuat supaya
  // keadaan kosong tidak berkedip sebelum data asli tiba.
  const [placesLoaded, setPlacesLoaded] = useState(false);
  const [recentDests, setRecentDests] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  useEffect(() => {
    if (!getSession()) return;
    let cancelled = false;
    fetchSavedPlaces().then((r) => {
      if (cancelled) return;
      setPlacesLoaded(true);
      if (r.status === "ok") {
        // lat/lng alamat tersimpan juga kolom numeric -> bisa
        // string dari pg; parse Number() + saring NaN (inspeksi 11).
        setSavedPlaces(
          r.places
            .map((p) => ({ ...p, lat: parseLat(p.lat), lng: parseLng(p.lng) }))
            .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
        );
      }
    });
    // Tujuan terakhir dari riwayat order asli (endpoint + field
    // yang sama seperti Aktivitas: GET /rides/history,
    // destination_address/destination_lat/destination_lng).
    // Gagal -> diam saja, Akses Cepat hanya dari alamat tersimpan.
    apiFetch("/rides/history?page=1&limit=10", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setHistoryLoaded(true);
      if (!r.ok) return;
      const raw = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
      const seen = new Set();
      const dests = [];
      for (const o of raw) {
        const label = o?.destination_address || o?.tujuan || "";
        // destination_lat/lng numeric Postgres tiba sebagai string
        // ("-7.6298000"); Number.isFinite mentah membuang semuanya
        // sehingga tujuan terakhir tidak pernah tampil (inspeksi
        // 11). Parse Number() dulu, NaN/luar rentang dibuang.
        const lat = parseLat(o?.destination_lat ?? o?.tujuanLat);
        const lng = parseLng(o?.destination_lng ?? o?.destination_lon ?? o?.tujuanLon);
        if (!label || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (o?.status === "CANCELLED") continue;
        const key = `${label}|${lat}|${lng}`;
        if (seen.has(key)) continue;
        seen.add(key);
        dests.push({ label, lat, lng });
      }
      setRecentDests(dests);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function goWithDest(label, lat, lon) {
    const q = `dest=${encodeURIComponent(label)}&dest_lat=${lat}&dest_lng=${lon}`;
    router.push(`/pesan-cepat?${q}`);
  }
  function onPickSuggestion(s) {
    const lat = parseLat(s?.lat);
    const lon = parseLng(s?.lon);
    if (s && Number.isFinite(lat) && Number.isFinite(lon)) {
      goWithDest(s.short || s.label, lat, lon);
    }
  }
  function onPickSaved(p) {
    const lat = parseLat(p?.lat);
    const lng = parseLng(p?.lng);
    if (p && Number.isFinite(lat) && Number.isFinite(lng)) {
      goWithDest(p.address || p.name, lat, lng);
    }
  }
  function onSearchSubmit(e) {
    e.preventDefault();
    router.push("/pesan-cepat");
  }

  // --- Kartu saldo + poin ASLI (pola Dompet/Profil) ---
  const [walletLoading, setWalletLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [balance, setBalance] = useState(0);
  const [synced, setSynced] = useState(false);
  const [walletSettled, setWalletSettled] = useState(false);
  const [walletNonce, setWalletNonce] = useState(0);
  // null = poin belum termuat/gagal -> jangan tampilkan angka.
  const [points, setPoints] = useState(null);
  // Saldo + poin tersimpan tampil sejak paint pertama (bukan
  // "Memuat saldo…" ±3 detik); angka server memperbarui diam-diam.
  useLayoutEffect(() => {
    if (!getSession()) return;
    setLoggedIn(true);
    setBalance(getBalance());
    setWalletLoading(false);
    try {
      const cachedPoints = Number(localStorage.getItem("tinulung-points"));
      if (Number.isFinite(cachedPoints) && cachedPoints >= 0
        && localStorage.getItem("tinulung-points") != null) {
        setPoints(cachedPoints);
      }
    } catch { /* abaikan */ }
  }, []);
  useEffect(() => {
    if (!getSession()) {
      // Cache kosong belum tentu tamu (cookie sah): tunggu
      // sinkronisasi sesi bersama sebelum menampilkan ajakan masuk.
      let cancelledGuest = false;
      syncSessionFromServer().then(() => {
        if (cancelledGuest) return;
        if (!getSession()) {
          setWalletLoading(false);
          setLoggedIn(false);
        } else {
          // Sesi server sah, cache baru terisi: jalankan ulang
          // efek dompet untuk mengambil saldo/poin asli.
          setLoggedIn(true);
          setBalance(getBalance());
          setWalletLoading(false);
          setWalletNonce(1);
        }
      }).catch(() => {
        if (!cancelledGuest) { setWalletLoading(false); setLoggedIn(false); }
      });
      return () => { cancelledGuest = true; };
    }
    setLoggedIn(true);
    let cancelled = false;
    apiFetch("/wallet", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setWalletLoading(false);
      setWalletSettled(true);
      if (r.ok) {
        const d = r.data || {};
        const v = d.balance ?? d.saldo;
        if (typeof v === "number" && v >= 0) {
          setBalance(v);
          cacheBalance(v);
          setSynced(true);
          return;
        }
      }
      setBalance(getBalance());
      setSynced(false);
    });
    apiFetch("/points", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      if (r.ok && typeof r.data?.points_balance === "number") {
        setPoints(r.data.points_balance);
        try { localStorage.setItem("tinulung-points", String(r.data.points_balance)); } catch { /* abaikan */ }
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletNonce]);

  // --- Jelajahi T-Food: hanya merchant aktif dari API publik ---
  const [merchants, setMerchants] = useState([]);
  useEffect(() => {
    let cancelled = false;
    apiFetch("/food/merchants").then((r) => {
      if (cancelled) return;
      if (r.ok && Array.isArray(r.data?.merchants)) {
        setMerchants(r.data.merchants.filter((m) => m && m.aktif !== false));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Baris Akses Cepat: alamat tersimpan dulu, lalu tujuan
  // terakhir yang belum terwakili alamat tersimpan; maks 4 baris.
  const QUICK_ICON = {
    Rumah: { icon: "home", tone: "blue" },
    Kantor: { icon: "briefcase", tone: "violet" },
    Hotel: { icon: "pin", tone: "teal" },
  };
  const quickItems = [
    ...savedPlaces.map((p) => ({
      key: `place-${p.id ?? p.name}`,
      title: p.name || p.address,
      sub: p.name ? p.address : "",
      label: p.address || p.name,
      lat: p.lat,
      lng: p.lng,
      ...(QUICK_ICON[p.category] || { icon: "pin", tone: "gray" }),
    })),
    ...recentDests
      .filter(
        (d) =>
          !savedPlaces.some(
            (p) => Math.abs(p.lat - d.lat) < 1e-5 && Math.abs(p.lng - d.lng) < 1e-5
          )
      )
      .map((d) => ({
        key: `recent-${d.label}|${d.lat}|${d.lng}`,
        title: d.label,
        sub: t("home.quickRecent"),
        label: d.label,
        lat: d.lat,
        lng: d.lng,
        icon: "clock",
        tone: "gray",
      })),
  ].slice(0, 4);
  const quickSettled = placesLoaded && historyLoaded;

  const promoTitle = lang === "en" ? PROMO.bannerTitle_en || PROMO.bannerTitle : PROMO.bannerTitle;
  const promoTerms =
    lang === "en" ? PROMO.terms_en?.[1] || PROMO.terms[1] : PROMO.terms[1];
  const promoService =
    lang === "en" ? PROMO.serviceLabel_en || PROMO.serviceLabel : PROMO.serviceLabel;

  return (
    <>
      {/* 1. Header gradasi biru + pill pencarian. */}
      <section className="hb-head" aria-label={t("home.heroAria")}>
        <div className="hb-head-row">
          <div className="hb-head-text">
            <p className="hb-greet">
              {firstName
                ? t(greetingKey).replace("{name}", firstName)
                : sessionKnown
                  ? t("home.greetGuest")
                  : <span className="hb-skel hb-skel--greet" aria-hidden="true" />}
            </p>
            <button type="button" className="hb-location" onClick={onLocationTap} aria-label={t("home.locationAria")}>
              <ServiceIcon name="pin" size={16} />
              <span className="hb-location-label">
                {locState === "ok" && locationLabel
                  ? locationLabel +
                    (locAccuracy > 100
                      ? ` · ±${Math.round(locAccuracy)} m`
                      : "")
                  : t("home.locationMine")}
              </span>
              <ServiceIcon name="chevron" size={14} />
            </button>
          </div>
          <Link
            className="hb-avatar"
            href={loggedIn ? "/dashboard/profil" : "/masuk"}
            aria-label={t("home.profileAria")}
          >
            {firstName ? (
              <span aria-hidden="true">{firstName.charAt(0).toUpperCase()}</span>
            ) : (
              <ServiceIcon name="user" size={22} />
            )}
          </Link>
        </div>
        <form className="hb-search hb-head-search" onSubmit={onSearchSubmit} role="search">
          <span className="hb-search-icon" aria-hidden="true">
            <ServiceIcon name="search" size={20} />
          </span>
          <AddressInput
            label={t("home.searchPill")}
            ariaLabel={t("home.searchPill")}
            value={query}
            onChange={setQuery}
            onSelect={onPickSuggestion}
            placeholder={t("home.searchPill")}
            saved={savedPlaces}
            onSavedSelect={onPickSaved}
          />
        </form>
      </section>

      {/* 2. Kartu saldo tumpang tindih di bawah header. */}
      <section className="hb-wallet2" aria-label={t("home.walletTitle")}>
        <div className="hb-wallet2-top">
          <div className="hb-wallet2-main">
            <p className="hb-wallet2-label">
              <ServiceIcon name="wallet" size={18} /> {t("home.walletTitle")}
            </p>
            {walletLoading && (
              <p className="hb-wallet2-balance" role="status" aria-label={t("home.walletLoading")}>
                <span className="hb-skel hb-skel--balance" aria-hidden="true" />
              </p>
            )}
            {!walletLoading && !loggedIn && (
              <>
                <p className="hb-wallet2-balance hb-wallet2-balance--text">{t("home.walletLogin")}</p>
                <p className="hb-wallet2-note">
                  <Link href="/masuk">{t("home.walletLoginCta")}</Link> {t("home.walletLoginSuffix")}
                </p>
              </>
            )}
            {!walletLoading && loggedIn && (
              <>
                <p className="hb-wallet2-balance">{rupiah(balance)}</p>
                {walletSettled && !synced && <p className="hb-wallet2-note">{t("home.walletNotSynced")}</p>}
              </>
            )}
          </div>
          {loggedIn && points !== null && (
            <Link className="hb-points" href="/dashboard/dompet#tukar-poin">
              <span className="hb-points-value">
                <ServiceIcon name="star" size={16} />
                {points.toLocaleString(lang === "en" ? "en-US" : "id-ID")}
              </span>
              <span className="hb-points-label">{t("home.pointsLabel")}</span>
            </Link>
          )}
        </div>
        <div className="hb-wallet2-divider" aria-hidden="true" />
        <div className="hb-wallet2-actions">
          <Link className="hb-wallet2-action" href="/dashboard/dompet">
            <span className="hb-wallet2-circle"><ServiceIcon name="scan" size={22} /></span>
            <span>{t("home.pay")}</span>
          </Link>
          <Link className="hb-wallet2-action" href="/dashboard/dompet#topup">
            <span className="hb-wallet2-circle"><ServiceIcon name="plus" size={22} /></span>
            <span>{t("home.topUpTile")}</span>
          </Link>
          <Link className="hb-wallet2-action" href="/dashboard/dompet#tukar-poin">
            <span className="hb-wallet2-circle"><ServiceIcon name="star" size={22} /></span>
            <span>{t("home.pointsLabel")}</span>
          </Link>
        </div>
      </section>

      {/* 3. Grid layanan 4×2 ikon pastel. */}
      <nav className="hb-grid" aria-label={t("home.services")}>
        {SERVICE_GRID.map((s) => (
          <Link key={s.key} className="hb-tile" href={s.href} prefetch aria-label={t(s.aria)}>
            <PastelServiceIcon name={s.icon} tone={s.tone} size={26} />
            <span className="hb-tile-name">{s.label || t(s.labelKey)}</span>
          </Link>
        ))}
      </nav>

      {/* 4. Bar Poin Tinulung — poin asli GET /points yang sama
          seperti kartu saldo; tanpa data asli bar tidak tampil. */}
      {loggedIn && points !== null && (
        <Link className="hb-pointsbar" href="/dashboard/dompet#tukar-poin" aria-label={t("home.pointsBarAria")}>
          <span className="ui-tile ui-tile--yellow" aria-hidden="true">
            <ServiceIcon name="star" size={24} />
          </span>
          <span className="hb-pointsbar-main">
            <span className="hb-pointsbar-title">{t("home.pointsBarTitle")}</span>
            <span className="hb-pointsbar-rule">{t("home.pointsBarRule")}</span>
          </span>
          <span className="hb-pointsbar-value">
            {t("home.pointsBarValue").replace(
              "{points}",
              points.toLocaleString(lang === "en" ? "en-US" : "id-ID")
            )}
          </span>
          <span className="hb-pointsbar-chevron" aria-hidden="true">
            <ServiceIcon name="chevron" size={18} />
          </span>
        </Link>
      )}

      {/* 5. Akses Cepat — alamat tersimpan + tujuan terakhir asli;
          tamu tidak melihat bagian ini. */}
      {loggedIn && !quickSettled && (
        <section className="hb-quick" aria-hidden="true">
          <div className="ui-section-head">
            <h2 className="ui-section-title">{t("home.quickTitle")}</h2>
          </div>
          <div className="ui-card ui-card--flush hb-quick-card hb-quick-skel">
            <span className="hb-skel hb-skel--row" />
            <span className="hb-skel hb-skel--row" />
          </div>
        </section>
      )}
      {loggedIn && quickSettled && (
        <section className="hb-quick" aria-label={t("home.quickTitle")}>
          <div className="ui-section-head">
            <h2 className="ui-section-title">{t("home.quickTitle")}</h2>
            <Link className="ui-section-link hb-quick-manage" href="/dashboard/alamat">
              {t("home.quickManage")}
            </Link>
          </div>
          {quickItems.length > 0 ? (
            <div className="ui-card ui-card--flush hb-quick-card">
              {quickItems.map((q) => (
                <button
                  key={q.key}
                  type="button"
                  className="ui-row"
                  onClick={() => goWithDest(q.label, q.lat, q.lng)}
                  aria-label={t("home.quickGoAria").replace("{name}", q.title)}
                >
                  <span className={`ui-tile ui-tile--${q.tone}`} aria-hidden="true">
                    <ServiceIcon name={q.icon} size={22} />
                  </span>
                  <span className="ui-row-main">
                    <span className="ui-row-title">{q.title}</span>
                    {q.sub && <span className="ui-row-sub">{q.sub}</span>}
                  </span>
                  <span className="ui-row-chevron" aria-hidden="true">
                    <ServiceIcon name="chevron" size={18} />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="ui-card hb-quick-empty">
              <p>{t("home.quickEmpty")}</p>
              <Link className="hb-quick-add" href="/dashboard/alamat">
                <ServiceIcon name="plus" size={16} /> {t("home.quickAdd")}
              </Link>
            </div>
          )}
        </section>
      )}

      {/* 6. Banner promo gradasi biru — voucher asli PROMOS. */}
      <Link className="hb-promo" href="/dashboard/promo" aria-label={`${promoTitle} — ${promoService}`}>
        <span className="hb-promo-icon" aria-hidden="true">
          <ServiceIcon name="percent" size={26} />
        </span>
        <span className="hb-promo-text">
          <strong>{promoTitle}</strong>
          <small>
            {promoService} · {promoTerms}
          </small>
        </span>
        <span className="hb-promo-cta">{t("home.promoCta")}</span>
      </Link>

      {/* 7. Jelajahi T-Food — hanya bila ada merchant aktif. */}
      {merchants.length > 0 && (
        <section className="hb-food" aria-label={t("home.exploreFood")}>
          <div className="hb-food-head">
            <h2>{t("home.exploreFood")}</h2>
            <Link href="/t-food">{t("home.promoSeeAll")}</Link>
          </div>
          <div className="hb-food-row">
            {merchants.map((m) => {
              const rating = [m.rating, m.avg_rating, m.average_rating].find(
                (v) => typeof v === "number" && v > 0
              );
              return (
                <Link key={m.id} className="hb-merchant" href={`/t-food/${m.id}`}>
                  {m.foto_url ? (
                    // Foto merchant asli dari API (bukan aset contoh).
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="hb-merchant-img" src={m.foto_url} alt="" loading="lazy" />
                  ) : (
                    <span className="hb-merchant-img hb-merchant-img--empty" aria-hidden="true">
                      <ServiceIcon name="food" size={30} />
                    </span>
                  )}
                  <span className="hb-merchant-name">{m.nama}</span>
                  <span className="hb-merchant-meta">
                    {rating !== undefined && (
                      <span className="hb-merchant-rating">
                        <ServiceIcon name="star" size={13} />
                        {rating.toLocaleString(lang === "en" ? "en-US" : "id-ID", {
                          maximumFractionDigits: 1,
                        })}
                      </span>
                    )}
                    {foodFrom != null && (
                      <span>
                        {t("home.deliveryFrom")} {rupiah(foodFrom)}
                      </span>
                    )}
                  </span>
                  {m.is_open === false && (
                    <span className="hb-merchant-closed">{t("home.merchantClosed")}</span>
                  )}
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}
