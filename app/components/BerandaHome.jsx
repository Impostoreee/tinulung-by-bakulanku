"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AddressInput from "./AddressInput";
import NotificationBell from "./NotificationBell";
import InstallApp from "./InstallApp";
import ServiceIcon, { PastelServiceIcon } from "./ServiceIcon";
import { fetchSavedPlaces } from "./savedPlaces";
import { getSession, getAccount, getBalance, setBalance as cacheBalance, syncSessionFromServer } from "../lib/dashboard";
import { useLanguage } from "./LanguageProvider";
import { apiFetch, customerHeaders, statusLabel } from "../lib/tinulung-api";
import { rupiah } from "../lib/services-public";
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

// Grid layanan 3 kolom × 2 baris persis pratinjau rebuild
// monokrom (18 Des 2026): T-Bike, T-Car, T-Delivere, T-Food,
// T-Mart, T-Shop. Sejak 1 Jan 2027 (Diioskyy) fokus sementara
// hanya T-Bike/T-Car: empat layanan lain tampil abu-abu berlabel
// "Coming Soon" dan tidak bisa diklik (bukan tautan).
const SERVICE_GRID = [
  { key: "bike", label: "T-Bike", icon: "motor", href: "/t-bike", aria: "home.bookBike" },
  { key: "car", label: "T-Car", icon: "car", href: "/t-bike?tab=car", aria: "home.bookCar" },
  { key: "delivere", label: "T-Delivere", icon: "box", comingSoon: true },
  { key: "food", label: "T-Food", icon: "food", comingSoon: true },
  { key: "mart", label: "T-Mart", icon: "store", comingSoon: true },
  { key: "shop", label: "T-Shop", icon: "bag", comingSoon: true },
];

// Beranda rebuild monokrom (Andrea 18 Des 2026, pratinjau
// pratinjau-rebuild-tinulung-customer — simpel, tanpa header
// gradasi/kartu tumpuk/banner bergambar/kartu poin besar):
//   1. avatar + sapaan jam + nama + lonceng (sheet notifikasi
//      promo/sistem/keamanan; titik hanya order aktif asli atau
//      masuk baru belum dilihat) + label lokasi asli.
//   2. search pill berfungsi (AddressInput yang ada: saran TomTom
//      + alamat tersimpan -> /pesan-cepat tujuan terisi).
//   3. satu baris saldo/poin ASLI (GET /wallet + GET /points,
//      pola lama: gagal -> saldo perangkat + catatan jujur;
//      tamu -> ajakan masuk) + tombol Top Up hitam.
//   4. kartu order aktif HANYA bila GET /rides/history memuat
//      order berstatus aktif (SEARCHING/ASSIGNED/ARRIVED/
//      IN_TRIP/SCHEDULED) — ketuk ke Aktivitas order itu.
//   5. grid 3 kolom 6 ubin layanan ikon garis lingkaran chip.
//   6. satu baris voucher ASLI (PROMOS) -> /dashboard/promo.
//   7. alamat terakhir: alamat tersimpan + tujuan terakhir ASLI
//      (maks 3 baris); kosong jujur + ajakan tambah alamat;
//      tamu tidak melihat bagian ini.
// "Jelajahi T-Food" lama dibuang mengikuti pratinjau simpel;
// T-Food tetap terjangkau dari ubinnya.
export default function BerandaHome() {
  const router = useRouter();
  const { lang, t } = useLanguage();

  // Prefetch rute layanan utama saat idle (performa 12 Des 2026):
  // ketuk ubin terasa langsung karena JS/CSS rute tujuan sudah
  // disiapkan. Dilewati pada mode hemat data / jaringan 2G.
  useEffect(() => {
    const conn = navigator.connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || "")) return undefined;
    const routes = ["/t-bike", "/pesan-cepat"];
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
  // Order aktif ASLI dari respons riwayat yang sama (tanpa fetch
  // tambahan): status aktif pola Aktivitas.
  const [activeOrder, setActiveOrder] = useState(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    // Cache sesi bisa kosong sesaat padahal cookie sah (kunjungan
    // ulang): tunggu sinkronisasi sesi dulu, jangan menyerah di
    // mount — dulu efek ini langsung return dan skeleton Akses
    // Cepat tidak pernah selesai (temuan uji login 18 Des 2026).
    // Kedua sumber juga wajib menandai "selesai" walau gagal,
    // supaya keadaan kosong jujur tampil, bukan skeleton abadi.
    (async () => {
      if (!getSession()) {
        await syncSessionFromServer().catch(() => null);
        if (cancelled) return;
        if (!getSession()) {
          setPlacesLoaded(true);
          setHistoryLoaded(true);
          return;
        }
      }
      loadQuick();
    })();
    function loadQuick() {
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
    }).catch(() => { if (!cancelled) setPlacesLoaded(true); });
    // Tujuan terakhir dari riwayat order asli (endpoint + field
    // yang sama seperti Aktivitas: GET /rides/history,
    // destination_address/destination_lat/destination_lng).
    // Gagal -> diam saja, Akses Cepat hanya dari alamat tersimpan.
    apiFetch("/rides/history?page=1&limit=10", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setHistoryLoaded(true);
      if (!r.ok) return;
      const raw = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
      const ACTIVE = ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP", "SCHEDULED"];
      const active = raw.find((o) => o && ACTIVE.includes(o.status));
      if (active) {
        setActiveOrder({
          id: active.id,
          service: active.service_type || active.name || "",
          status: active.status,
          dest: active.destination_address || active.tujuan || "",
        });
      }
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
    }).catch(() => { if (!cancelled) setHistoryLoaded(true); });
    }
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
  ].slice(0, 3);
  const quickSettled = placesLoaded && historyLoaded;

  const promoTitle = lang === "en" ? PROMO.bannerTitle_en || PROMO.bannerTitle : PROMO.bannerTitle;
  const promoTerms =
    lang === "en" ? PROMO.terms_en?.[1] || PROMO.terms[1] : PROMO.terms[1];
  const promoService =
    lang === "en" ? PROMO.serviceLabel_en || PROMO.serviceLabel : PROMO.serviceLabel;

  const greetWord = t(greetingKey).replace("{name}", "").replace(/,\s*$/, ",");

  return (
    <div className="rb-home">
      {/* 1. Avatar + sapaan jam + nama + lonceng. */}
      <section className="rb-home-head" aria-label={t("home.heroAria")}>
        <div className="rb-home-top">
          <Link
            className="rb-home-avatar"
            href={loggedIn ? "/dashboard/profil" : "/masuk"}
            aria-label={t("home.profileAria")}
          >
            {firstName ? (
              <span aria-hidden="true">{firstName.charAt(0).toUpperCase()}</span>
            ) : (
              <ServiceIcon name="user" size={22} />
            )}
          </Link>
          <div className="rb-home-greet">
            {firstName ? (
              <>
                <small>{greetWord}</small>
                <b>{firstName}</b>
              </>
            ) : sessionKnown ? (
              <b>{t("home.greetGuest")}</b>
            ) : (
              <span className="hb-skel hb-skel--greet" aria-hidden="true" />
            )}
            <button type="button" className="hb-location rb-home-location" onClick={onLocationTap} aria-label={t("home.locationAria")}>
              <ServiceIcon name="pin" size={14} />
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
          {/* Lonceng membuka panel dropdown notifikasi dari ikon
              (Transaksi/Promo/Info), BUKAN Aktivitas (Andrea 18
              Des 2026 18:51 WIB). Aktivitas tetap dari menu bawah. */}
          <NotificationBell lang={lang} />
        </div>

        {/* 2. Search pill berfungsi (AddressInput yang ada). */}
        <form className="hb-search rb-home-search" onSubmit={onSearchSubmit} role="search">
          <span className="hb-search-icon" aria-hidden="true">
            <ServiceIcon name="search" size={20} />
          </span>
          <AddressInput
            label={t("home.searchLabel")}
            ariaLabel={t("home.searchLabel")}
            value={query}
            onChange={setQuery}
            onSelect={onPickSuggestion}
            placeholder={t("home.searchLabel")}
            saved={savedPlaces}
            onSavedSelect={onPickSaved}
          />
        </form>

        {/* 3. Satu baris saldo/poin + Top Up. */}
        <div className="rb-saldo-row">
          <Link className="rb-saldo-main" href="/dashboard/dompet" aria-label={t("home.walletTitle")}>
            <small>
              {t("home.walletTitle")}
              {loggedIn && points !== null && (
                <> · {points.toLocaleString(lang === "en" ? "en-US" : "id-ID")} {t("home.pointsLabel")}</>
              )}
            </small>
            {walletLoading ? (
              <b role="status" aria-label={t("home.walletLoading")}>
                <span className="hb-skel hb-skel--balance" aria-hidden="true" />
              </b>
            ) : !loggedIn ? (
              <b className="rb-saldo-login">{t("home.walletLogin")}</b>
            ) : (
              <b>{rupiah(balance)}</b>
            )}
            {loggedIn && walletSettled && !synced && (
              <small className="rb-saldo-note">{t("home.walletNotSynced")}</small>
            )}
          </Link>
          <Link className="rb-topup" href={loggedIn ? "/dashboard/dompet#topup" : "/masuk"}>
            <ServiceIcon name="plus" size={16} />
            {t("home.topUpTile")}
          </Link>
        </div>

        {/* 4. Kartu order aktif — hanya dari data asli. */}
        {activeOrder && (
          <Link
            className="rb-active-order"
            href={`/dashboard/aktivitas?order=${encodeURIComponent(activeOrder.id)}`}
          >
            <span className="rb-active-icon" aria-hidden="true">
              <ServiceIcon name="activity" size={22} />
            </span>
            <span className="rb-active-main">
              <b>{activeOrder.service || statusLabel(activeOrder.status, lang)}</b>
              <span>
                {statusLabel(activeOrder.status, lang)}
                {activeOrder.dest ? ` · ${activeOrder.dest}` : ""}
              </span>
            </span>
            <ServiceIcon name="chevron" size={18} />
          </Link>
        )}
      </section>

      {/* 5. Grid 3 kolom 6 ubin layanan. */}
      <nav className="rb-tiles" aria-label={t("home.services")}>
        {SERVICE_GRID.map((s) => s.comingSoon ? (
          <div key={s.key} className="rb-tile svc-coming-soon" aria-disabled="true" aria-label={`${s.label} — ${t("home.soon")}`}>
            <PastelServiceIcon name={s.icon} size={28} />
            <span>{s.label}</span>
            <span className="svc-soon-label">{t("home.soon")}</span>
          </div>
        ) : (
          <Link key={s.key} className="rb-tile" href={s.href} prefetch aria-label={t(s.aria)}>
            <PastelServiceIcon name={s.icon} size={28} />
            <span>{s.label}</span>
          </Link>
        ))}
      </nav>

      {/* 6. Satu baris voucher asli. */}
      <div className="rb-home-divider" aria-hidden="true" />
      <Link className="rb-voucher-row" href="/dashboard/promo" aria-label={`${promoTitle} — ${promoService}`}>
        <ServiceIcon name="percent" size={24} />
        <span className="rb-voucher-main">
          <b>{promoTitle}</b>
          <span>
            {promoService} · {promoTerms}
          </span>
        </span>
        <ServiceIcon name="chevron" size={18} />
      </Link>

      {/* 6b. Pasang aplikasi PWA (Diioskyy 1 Jan 2027): kartu
          monokrom yang bisa ditutup, sembunyi bila sudah
          terpasang/ditolak baru-baru ini/tidak didukung. */}
      <InstallApp variant="card" />

      {/* 7. Alamat terakhir asli; tamu tidak melihat bagian ini. */}
      {loggedIn && !quickSettled && (
        <section aria-hidden="true">
          <h2 className="rb-home-sec">{t("home.quickTitle")}</h2>
          <div className="hb-quick-skel">
            <span className="hb-skel hb-skel--row" />
            <span className="hb-skel hb-skel--row" />
          </div>
        </section>
      )}
      {loggedIn && quickSettled && (
        <section aria-label={t("home.quickTitle")}>
          <div className="rb-home-sec-row">
            <h2 className="rb-home-sec">{t("home.quickTitle")}</h2>
            <Link className="rb-home-manage" href="/dashboard/alamat">
              {t("home.quickManage")}
            </Link>
          </div>
          {quickItems.length > 0 ? (
            quickItems.map((q) => (
              <button
                key={q.key}
                type="button"
                className="rb-place-row"
                onClick={() => goWithDest(q.label, q.lat, q.lng)}
                aria-label={t("home.quickGoAria").replace("{name}", q.title)}
              >
                <span className="rb-place-icon" aria-hidden="true">
                  <ServiceIcon name={q.icon} size={20} />
                </span>
                <span className="rb-place-main">
                  <b>{q.title}</b>
                  {q.sub && <span>{q.sub}</span>}
                </span>
                <ServiceIcon name="chevron" size={18} />
              </button>
            ))
          ) : (
            <div className="hb-quick-empty">
              <p>{t("home.quickEmpty")}</p>
              <Link className="hb-quick-add" href="/dashboard/alamat">
                <ServiceIcon name="plus" size={16} /> {t("home.quickAdd")}
              </Link>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
