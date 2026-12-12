"use client";

// T-Bike/T-Car customer layar penuh pola pratinjau final
// (Andrea 12 Des 2026 12:45 WIB "sudah bagus terapkan… 100%
// samakan bentuk gaya dan animasinya"): Mau pergi -> Set lokasi
// jemput -> peta rute + sheet layanan tiga posisi, tab
// T-Bike|T-Car swipe, CEPAT/HEMAT (Hemat 90% Cepat, server),
// kartu kedua Comfort/XL, sheet pembayaran, halaman Voucher,
// sheet jadwal kalender T-Car. Data asli: GPS, TomTom, fare-quote
// server, voucher server, saldo/poin asli, order sungguhan pola
// QuickOrder. Split bill belum ada servernya -> sheet jujur.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";
import { getAccount, getSession, syncSessionFromServer } from "../lib/dashboard";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import {
  locatePrecise, readPrecisePickup, routeVia, savePrecisePickup,
  geocodeAddress, reverseGeocode, distanceMeters,
} from "../lib/tomtom";
import { PROMOS, findPromo, promoAppliesToService, promoMeetsMinOrder, calculateDiscount } from "../lib/promos";
import { fetchSavedPlaces } from "./savedPlaces";
import TomTomMap from "./TomTomMap";
import SearchingDriverScreen from "./SearchingDriverScreen";
import {
  TBK_SERVICES, findTbkService, servicesForTab, fetchTbkQuotes,
  submitTbkOrder, loadTbkRecentPlaces, saveTbkRecentPlace,
  loadPrimaryPayment, savePrimaryPayment, formatRupiah,
} from "../lib/tbike-client";

const APP_FEE = 2000;
const MAX_STOPS = 5;

function placeOf(p) {
  if (!p) return null;
  const lat = Number(p.lat);
  const lng = Number(p.lng ?? p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    address: p.address || p.label || p.name || "",
    label: p.label || p.name || p.address || "",
    lat, lng,
    mine: Boolean(p.mine),
    accuracy: Number.isFinite(Number(p.accuracy)) ? Number(p.accuracy) : null,
  };
}

function Icon({ name, size = 20 }) {
  // Ikon persis pratinjau final (jalur SVG yang sama).
  const paths = {
    back: <path d="M19 12H5m6-7-7 7 7 7" />,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></>,
    home: <path fill="currentColor" stroke="none" d="M12 3 2.5 11.5h2.7V21h5.3v-6h2.9v6h5.3v-9.5h2.8Z" />,
    briefcase: <path fill="currentColor" stroke="none" d="M9 6V5a3 3 0 0 1 3-3 3 3 0 0 1 3 3v1h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm2 0h2V5a1 1 0 1 0-2 0Z" />,
    pin: <><path d="M12 21s-7-5.5-7-11a7 7 0 1 1 14 0c0 5.5-7 11-7 11Z" /><circle cx="12" cy="10" r="2.6" /></>,
    clock: <path d="M12 6v6l4 2.4" />,
    target: <><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" /><path d="M12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5" /></>,
    calendar: <path fill="currentColor" stroke="none" d="M7 2v3H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2V2h-2v3H9V2ZM5 10h14v10H5Zm3 3h3v3H8Zm5 0h3v3h-3Z" />,
    calendarClock: <path fill="currentColor" stroke="none" d="M7 2v3H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h6.2A6 6 0 0 1 10 17.6V10H5V7h14v3h-4.6a6 6 0 0 1 4.6 3.4V7a2 2 0 0 0-2-2h-2V2h-2v3H9V2Zm10.5 12A4.5 4.5 0 1 1 13 18.5 4.5 4.5 0 0 1 17.5 14Zm.8 3.2-2.3-1.4V15h1.4v2l1.6 1Z" />,
    wallet: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10h18M16.5 15h.01" /></>,
    cash: <><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><circle cx="12" cy="12" r="3.2" /></>,
    qr: <path fill="currentColor" stroke="none" d="M4 4h7v7H4Zm2 2v3h3V6Zm7-2h7v7h-7Zm2 2v3h3V6ZM4 13h7v7H4Zm2 2v3h3v-3Zm7-2h3v3h-3Zm4 0h3v3h-3Zm-4 4h3v3h-3Zm4 0h3v3h-3Z" />,
    ticket: <path fill="currentColor" stroke="none" d="M21.4 11.6 12.4 2.6A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7c0 .5.2 1 .6 1.4l9 9a2 2 0 0 0 2.8 0l7-7a2 2 0 0 0 0-2.8ZM6.5 8A1.5 1.5 0 1 1 8 6.5 1.5 1.5 0 0 1 6.5 8Z" />,
    scissors: <><circle cx="6" cy="7" r="2.6" /><circle cx="6" cy="17" r="2.6" /><path d="M8.2 8.8 20 19M8.2 15.2 20 5" /></>,
    chevron: <path d="m9 5 7 7-7 7" />,
    plus: <path d="M12 5v14M5 12h14" />,
    x: <path d="M5 5l14 14M19 5L5 19" />,
    bike: <><circle cx="5.5" cy="17.5" r="3" /><circle cx="18.5" cy="17.5" r="3" /><path d="M8.5 17.5h7M15.5 17.5 13 9h-2.5M10.5 9 8 17.5M13 9l3.5 3h2" /></>,
    car: <><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" /><circle cx="7" cy="17" r="2" /><path d="M9 17h6" /><circle cx="17" cy="17" r="2" /></>,
    nav: <path d="M12 20V5m-6 6 6-6 6 6" />,
    swap: <path d="M7 4v13M4 14l3 3 3-3M17 20V7M14 10l3-3 3 3" />,
    sparkle: <path fill="currentColor" stroke="none" d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8Zm7 12 .9 3.1L23 18l-3.1.9L19 22l-.9-3.1L15 18l3.1-.9Z" />,
    grid: <><g fill="currentColor" stroke="none"><rect x="3" y="3" width="8" height="8" rx="2.5" /><rect x="13" y="3" width="8" height="8" rx="2.5" /><rect x="3" y="13" width="8" height="8" rx="2.5" /></g><path d="M17 13v8m-4-4h8" /></>,
    note: <path fill="currentColor" stroke="none" transform="translate(-1.5 -1) scale(.96)" d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 5v2h8V8Zm0 4v2h6v-2Zm11 5.5a3.5 3.5 0 1 1-3.5 3.5A3.5 3.5 0 0 1 18 17.5Zm.7 1.8h-1.4v-1.4h-1.4v1.4h-1.4v1.4h1.4v1.4h1.4v-1.4h1.4Z" />,
    bookmark: <path fill="currentColor" stroke="none" d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1Z" />,
    person: <g fill="currentColor" stroke="none"><circle cx="12" cy="8" r="4.2" /><path d="M3.5 21c.8-4.2 4.2-6.5 8.5-6.5s7.7 2.3 8.5 6.5Z" /></g>,
    people: <g fill="currentColor" stroke="none"><circle cx="9" cy="8.5" r="3.6" /><path d="M1.8 20c.7-3.6 3.6-5.6 7.2-5.6s6.5 2 7.2 5.6Z" /><circle cx="17.2" cy="9.5" r="3" /><path d="M16.4 14.7c2.9.3 5 2.1 5.6 5.3h-4.6c-.2-2.1-.6-3.9-1-5.3Z" /></g>,
    chevronUp: <path d="m5 15 7-7 7 7" />,
    doc: <path fill="currentColor" stroke="none" d="M4 3h13l4 4v14H4Zm2 4v2h9V7Zm0 4v2h12v-2Zm0 4v2h8v-2Z" />,
    arrowRight: <path d="M4 12h15m-6-7 7 7-7 7" />,
  };
  const strokeWidth = { back: 2.4, clock: 2.6, nav: 3, x: 2.6, chevron: 2.4, search: 2.2, target: 2.2, scissors: 2.1, grid: 2.4, arrowRight: 2.8 }[name] || 2;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] || paths.pin}
    </svg>
  );
}

// Ilustrasi kendaraan persis pratinjau (motorSVG/carSVG).
function VehicleArt({ kind, body, dark, xl = false }) {
  if (kind === "car") {
    return (
      <svg viewBox="0 0 100 64" aria-hidden="true">
        <path d={xl
          ? "M6 46c0-7 3-10 10-12l7-15c1.6-3.4 4.6-5 9-5h34c4.4 0 7.4 1.6 9 5l7 14c7 2 12 5 12 13v4H6Z"
          : "M8 44c0-6 4-9 12-11l9-13c2-3 5-4 9-4h24c4 0 7 1 10 4l9 12c7 2 11 5 11 12v6H8Z"} fill={body} />
        <path d="M32 31l7-10h11v10Zm22 0V21h8l8 10Z" fill="#17356E" opacity=".85" />
        <path d="M14 40h72" stroke="#fff" strokeWidth="2.4" opacity=".35" />
        <rect x="56" y="35" width="9" height="3" rx="1.5" fill="#17356E" opacity=".55" />
        <circle cx="26" cy="50" r="9" fill="#22304A" /><circle cx="26" cy="50" r="4" fill="#C9D6E8" />
        <circle cx="74" cy="50" r="9" fill="#22304A" /><circle cx="74" cy="50" r="4" fill="#C9D6E8" />
        <rect x="84" y="38" width="7" height="4" rx="2" fill="#FFD66B" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 96 68" aria-hidden="true">
      <circle cx="20" cy="54" r="11" fill="#22304A" /><circle cx="20" cy="54" r="5" fill="#C9D6E8" />
      <circle cx="78" cy="54" r="11" fill="#22304A" /><circle cx="78" cy="54" r="5" fill="#C9D6E8" />
      <path d="M20 54 36 34h14l10 12 18 8-6 2H58L46 42H34L26 54Z" fill={body} />
      <path d="M62 22l10 14 8 18h-8L62 34Z" fill={dark} />
      <rect x="30" y="28" width="24" height="7" rx="3.5" fill="#17356E" />
      <path d="M36 40h14l4 6H40Z" fill="#fff" opacity=".35" />
      <circle cx="84" cy="42" r="3.4" fill="#FFD66B" />
      <circle cx="46" cy="12" r="7" fill="#F2C49B" /><path d="M39 12a7 7 0 0 1 14 0Z" fill={dark} />
      <rect x="46" y="10.5" width="7" height="3" rx="1.5" fill="#17356E" />
      <path d="M42 19l-4 12h10l4-8 8 4 3-5-10-6Z" fill={dark} />
    </svg>
  );
}

export default function TBikeApp() {
  const { lang, t } = useLanguage();
  const { theme } = useTheme();
  const dark = theme === "dark";
  const router = useRouter();
  const searchParams = useSearchParams();
  const tt = useCallback((key, vars) => {
    let s = t(key);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  }, [t]);

  const svcParam = searchParams.get("svc");
  const tabParam = searchParams.get("tab");
  const initialService = findTbkService(svcParam)?.id
    || (tabParam === "car" ? "hemat" : "motor");

  const [authed, setAuthed] = useState(null);
  const [screen, setScreen] = useState("home"); // home|search|setpickup|service
  const [searchMode, setSearchMode] = useState("dest"); // dest|pickup|stop|save-home|save-office
  const [tab, setTab] = useState(findTbkService(initialService).tab);
  const [selectedService, setSelectedService] = useState(initialService);
  const [pickup, setPickup] = useState(null);
  const [destination, setDestination] = useState(null);
  const [stops, setStops] = useState([]);
  const [savedPlaces, setSavedPlaces] = useState([]);
  const [recentPlaces, setRecentPlaces] = useState([]);
  const [userName, setUserName] = useState("");
  const [route, setRoute] = useState(null);
  const [routeState, setRouteState] = useState("idle");
  const [quotes, setQuotes] = useState({});
  const [fares, setFares] = useState({});
  const [quotesState, setQuotesState] = useState("idle");
  const [paymentMethod, setPaymentMethod] = useState(() => loadPrimaryPayment());
  const [primaryPayment, setPrimaryPayment] = useState(() => loadPrimaryPayment());
  const [promoId, setPromoId] = useState(null);
  const [promoCheck, setPromoCheck] = useState(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [sheet, setSheet] = useState(null); // payment|schedule|split|switch
  const [pendingPromo, setPendingPromo] = useState(null);
  const [scheduledAt, setScheduledAt] = useState(null); // Date | null
  const [walletBalance, setWalletBalance] = useState(null);
  const [pointsBalance, setPointsBalance] = useState(null);
  const [pickupLocating, setPickupLocating] = useState(false);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [createdOrderId, setCreatedOrderId] = useState(null);
  const [searching, setSearching] = useState(null); // {orderId, dispatchFailed}
  const [tabSkeleton, setTabSkeleton] = useState(false);
  const [refitNonce, setRefitNonce] = useState(0);
  const [focusPoint, setFocusPoint] = useState(null);
  const routeSeq = useRef(0);
  const submitLock = useRef(false);
  const pickupRef = useRef(null);
  const noticeTimer = useRef(null);

  const showNotice = useCallback((msg) => {
    setNotice(msg);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 2000);
  }, []);

  // Tinggi area terlihat Safari iOS (toolbar bawah): 100dvh/fixed
  // inset:0 bisa lebih tinggi dari yang terlihat sehingga footer
  // tertutup toolbar (video Andrea 12 Des 15:17 WIB). Pakai
  // visualViewport sebagai --tbk-vh dan perbarui saat toolbar
  // muncul/hilang atau orientasi berubah.
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    const apply = () => {
      const h = vv ? vv.height : window.innerHeight;
      document.documentElement.style.setProperty("--tbk-vh", `${Math.round(h)}px`);
    };
    apply(); // sebelum paint pertama: footer tidak melompat
    vv?.addEventListener("resize", apply);
    vv?.addEventListener("scroll", apply);
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", apply);
    // Safari bfcache: halaman yang dipulihkan dari cache
    // back/forward menjalankan bundle LAMA tanpa memuat ulang
    // (Andrea tidak melihat perubahan sesudah deploy). Muat ulang
    // sekali supaya HTML/chunk terbaru yang tampil.
    const onPageShow = (e) => { if (e.persisted) window.location.reload(); };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      vv?.removeEventListener("resize", apply);
      vv?.removeEventListener("scroll", apply);
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", apply);
      window.removeEventListener("pageshow", onPageShow);
      document.documentElement.style.removeProperty("--tbk-vh");
    };
  }, []);
  // Layar berganti: nolkan geseran horizontal sisa Safari.
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);

  // Auth-gate customer pola T-Food/T-Delivere.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!getSession()) {
        const result = await syncSessionFromServer().catch(() => null);
        if (cancelled) return;
        if (!result || result.status === "guest" || !getSession()) {
          router.replace("/masuk");
          setAuthed(false);
          return;
        }
      }
      if (cancelled) return;
      const account = getAccount() || {};
      const session = getSession() || {};
      setUserName(account.name || session.name || "");
      setAuthed(true);
    })();
    return () => { cancelled = true; };
  }, [router]);

  useEffect(() => { pickupRef.current = pickup; }, [pickup]);

  // Default jemput "Lokasi saya": cache presisi Beranda ≤5 menit,
  // selain itu GPS presisi + nama jalan asli. Gagal -> tetap kosong,
  // bisa dipilih manual; tidak mengarang alamat.
  useEffect(() => {
    setRecentPlaces(loadTbkRecentPlaces());
    const precise = readPrecisePickup();
    if (precise) {
      setPickup({
        address: precise.label || "", label: precise.short || precise.label || "",
        lat: precise.lat, lng: precise.lon, mine: true,
        accuracy: Number.isFinite(Number(precise.accuracy)) ? Number(precise.accuracy) : null,
      });
      return undefined;
    }
    let cancelled = false;
    setPickupLocating(true);
    locatePrecise(t("tbk.myLocation")).then((res) => {
      if (cancelled) return;
      setPickupLocating(false);
      if (!res?.place || pickupRef.current) return;
      savePrecisePickup(res.place, res.accuracy);
      setPickup({
        address: res.place.label || "", label: res.place.short || res.place.label || "",
        lat: res.place.lat, lng: res.place.lon, mine: true, accuracy: res.accuracy,
      });
    }).catch(() => { if (!cancelled) setPickupLocating(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Alamat tersimpan + tujuan terakhir asli + saldo + poin asli.
  useEffect(() => {
    if (!authed) return undefined;
    let cancelled = false;
    fetchSavedPlaces().then((r) => {
      if (cancelled || r.status !== "ok") return;
      setSavedPlaces(r.places.map((p) => ({ ...placeOf(p), id: p.id, name: p.name, category: p.category, label: p.name || p.address })).filter((p) => p.lat != null));
    });
    apiFetch("/rides/history?page=1&limit=10", { headers: customerHeaders() }).then((r) => {
      if (cancelled || !r.ok) return;
      const raw = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
      const seen = new Set();
      const dests = [];
      for (const o of raw) {
        if (o?.status === "CANCELLED") continue;
        const p = placeOf({ address: o?.destination_address, lat: o?.destination_lat, lng: o?.destination_lng });
        if (!p || !p.address) continue;
        const key = `${p.address}|${p.lat}|${p.lng}`;
        if (seen.has(key)) continue;
        seen.add(key);
        dests.push({ ...p, label: p.address });
      }
      setRecentPlaces((prev) => {
        const keys = new Set(prev.map((x) => `${x.address}|${x.lat}|${x.lng}`));
        return [...prev, ...dests.filter((x) => !keys.has(`${x.address}|${x.lat}|${x.lng}`))].slice(0, 8);
      });
    });
    apiFetch("/wallet", { headers: customerHeaders() }).then((r) => {
      if (cancelled || !r.ok) return;
      const v = r.data?.balance ?? r.data?.saldo;
      if (Number.isFinite(Number(v))) setWalletBalance(Number(v));
    }).catch(() => {});
    apiFetch("/points", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      if (r.ok && typeof r.data?.points_balance === "number") setPointsBalance(r.data.points_balance);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [authed]);

  // Kunci pasangan jemput-tujuan dibulatkan 4 desimal (~11 m):
  // jitter GPS/render tidak memicu hitung ulang rute+fare-quote.
  // Rute+quote hanya SEKALI per pasangan stabil (video 20:22 WIB:
  // rute dihitung ulang terus, jarak 36,9 -> 36,5 km, harga
  // berkedip skeleton, kamera zoom jemput<->rute bergantian).
  const pointsKey = useMemo(() => {
    if (!pickup || !destination) return "";
    return [pickup, ...stops, destination]
      .map((p) => `${Number(p.lat).toFixed(4)},${Number(p.lng).toFixed(4)}`).join(":");
  }, [pickup, destination, stops]);
  const loadedKeyRef = useRef("");
  const loadingKeyRef = useRef("");
  const hasRouteRef = useRef(false);

  const loadRouteAndQuotes = useCallback(async (force = false) => {
    if (!pickup || !destination || !pointsKey) return;
    if (!force && (loadedKeyRef.current === pointsKey || loadingKeyRef.current === pointsKey)) return;
    loadingKeyRef.current = pointsKey;
    const seq = ++routeSeq.current;
    // Harga/jarak yang sudah ada TIDAK dikosongkan: tidak ada
    // kedipan skeleton selagi hitung ulang di latar.
    if (!hasRouteRef.current) {
      setRouteState("loading");
      setQuotesState("loading");
    }
    const points = [pickup, ...stops, destination].map((p) => ({ lat: p.lat, lon: p.lng }));
    const r = await routeVia(points).catch(() => null);
    if (routeSeq.current !== seq) return;
    loadingKeyRef.current = "";
    if (!r) {
      if (!hasRouteRef.current) {
        setRouteState("error");
        setQuotesState("error");
      }
      return;
    }
    hasRouteRef.current = true;
    loadedKeyRef.current = pointsKey;
    setRoute({ distanceKm: r.km, durationMin: r.minutes, geometry: r.geometry });
    setRouteState("ok");
    try {
      const q = await fetchTbkQuotes(r.km);
      if (routeSeq.current !== seq) return;
      setQuotes(q.quotes || {});
      setFares(q.fares || {});
      setQuotesState("ok");
    } catch {
      if (routeSeq.current !== seq) return;
      if (!hasRouteRef.current) setQuotesState("error");
    }
  }, [pickup, destination, stops, pointsKey]);

  useEffect(() => {
    if (pointsKey) loadRouteAndQuotes();
    else {
      routeSeq.current += 1;
      loadedKeyRef.current = "";
      loadingKeyRef.current = "";
      hasRouteRef.current = false;
      setRoute(null);
      setRouteState("idle");
      setQuotes({});
      setFares({});
      setQuotesState("idle");
    }
  }, [pointsKey, loadRouteAndQuotes]);

  const distanceKm = route?.distanceKm ?? null;
  const tooFar = distanceKm != null && distanceKm > 300;
  const fare = fares[selectedService] ?? null;
  const appliedPromo = promoId ? findPromo(promoId) : null;
  const promoApplies = Boolean(
    appliedPromo && fare != null
    && promoAppliesToService(appliedPromo, selectedService)
    && promoMeetsMinOrder(appliedPromo, fare),
  );
  const discount = promoApplies ? calculateDiscount(appliedPromo, fare).discount : 0;
  const total = fare == null ? null : fare - discount + APP_FEE;
  const pointsEarn = fare == null ? 0 : Math.floor((fare - discount + APP_FEE) / 1000);

  useEffect(() => {
    if (promoId && fare != null && !promoApplies) setPromoId(null);
  }, [promoId, fare, promoApplies]);

  const saldoInsufficient = walletBalance != null && total != null && walletBalance < total;
  const saldoNoticePending = useRef(false);
  useEffect(() => {
    if (paymentMethod === "Saldo" && saldoInsufficient) {
      setPaymentMethod("Tunai");
      // Toast pola T-Delivere: jangan berubah diam-diam. Bila layar
      // layanan belum tampil, antrekan sampai layar itu tampil.
      if (screen === "service") showNotice(tt("tbk.saldoSwitched"));
      else saldoNoticePending.current = true;
    }
  }, [paymentMethod, saldoInsufficient, showNotice, tt, screen]);
  useEffect(() => {
    if (screen === "service" && saldoNoticePending.current) {
      saldoNoticePending.current = false;
      showNotice(tt("tbk.saldoSwitched"));
    }
  }, [screen, showNotice, tt]);

  const voucherCount = PROMOS.filter((p) => promoAppliesToService(p, selectedService)).length;
  const voucherPillLabel = promoApplies
    ? tt("tbk.voucherAppliedLabel", { amount: formatRupiah(discount) })
    : voucherCount > 0
      ? tt("tbk.voucherCount", { n: voucherCount })
      : tt("tbk.voucher");

  function priceFor(serviceId) {
    const f = fares[serviceId];
    if (f == null) return null;
    let d = 0;
    if (appliedPromo && promoAppliesToService(appliedPromo, serviceId) && promoMeetsMinOrder(appliedPromo, f)) {
      d = calculateDiscount(appliedPromo, f).discount;
    }
    return { total: f - d + APP_FEE, original: f + APP_FEE, discount: d };
  }

  function switchTab(next) {
    if (next === tab) return;
    setTab(next);
    // URL mengikuti tab (jangan tertinggal ?tab=car di T-Bike).
    try {
      const url = new URL(window.location.href);
      if (next === "car") url.searchParams.set("tab", "car");
      else url.searchParams.delete("tab");
      url.searchParams.delete("svc");
      window.history.replaceState(null, "", url);
    } catch { /* abaikan */ }
    const svc = servicesForTab(next).find((s) => s.tier === "cepat");
    setSelectedService(svc.id);
    setTabSkeleton(true);
    setTimeout(() => setTabSkeleton(false), 380);
  }

  function rememberPlace(p) {
    setRecentPlaces(saveTbkRecentPlace(p));
  }

  // Bookmark alamat terakhir (pratinjau) = simpan/hapus alamat
  // favorit asli lewat /places.
  async function toggleBookmark(place) {
    const p = placeOf(place);
    if (!p) return;
    const name = (p.label || p.address).split(",")[0];
    const existing = savedPlaces.find((x) => x.address === p.address
      && Math.abs(x.lat - p.lat) < 1e-6 && Math.abs(x.lng - p.lng) < 1e-6);
    if (existing?.id) {
      const res = await apiFetch(`/places/${existing.id}`, { method: "DELETE" }).catch(() => null);
      if (res?.ok) {
        setSavedPlaces((prev) => prev.filter((x) => x.id !== existing.id));
        showNotice(tt("tbk.unsavedToast", { name }));
      }
      return;
    }
    const res = await apiFetch("/places", {
      method: "POST",
      body: { type: "PERSONAL", name, address: p.address, lat: p.lat, lng: p.lng, category: "Lainnya" },
    }).catch(() => null);
    if (res?.ok) {
      const saved = res.data?.place || {};
      setSavedPlaces((prev) => [...prev, {
        ...p, id: saved.id, name, category: "Lainnya", label: name,
      }]);
      showNotice(tt("tbk.savedToast", { name }));
    }
  }

  function goService() {
    setScreen("service");
  }

  async function onSelectPlace(place) {
    const p = placeOf(place);
    if (!p) return;
    if (searchMode === "save-home" || searchMode === "save-office") {
      const category = searchMode === "save-home" ? "Rumah" : "Kantor";
      const res = await apiFetch("/places", {
        method: "POST",
        body: { type: category === "Kantor" ? "BUSINESS" : "PERSONAL", name: category, address: p.address, lat: p.lat, lng: p.lng, category },
      }).catch(() => null);
      if (res?.ok) {
        setSavedPlaces((prev) => [...prev, { ...p, name: category, category, label: category }]);
      }
      setScreen("home");
      return;
    }
    rememberPlace(p);
    if (searchMode === "pickup") {
      setPickup(p);
      if (destination) goService();
      else { setSearchMode("dest"); setScreen("search"); }
    } else if (searchMode === "stop") {
      setStops((prev) => [...prev, p].slice(0, MAX_STOPS));
      goService();
    } else {
      setDestination(p);
      if (pickup) goService();
      else setScreen("setpickup");
    }
  }

  function pickRecent(p) {
    const place = placeOf(p);
    if (!place) return;
    rememberPlace(place);
    setDestination(place);
    setScreen("setpickup");
  }

  function savedByCategory(cat) {
    return savedPlaces.find((p) => (p.category || p.name) === cat) || null;
  }

  async function openVoucher() {
    setVoucherOpen(true);
    if (distanceKm == null) return;
    setPromoChecking(true);
    setPromoCheck(null);
    const res = await apiFetch("/promos/validate", {
      method: "POST",
      body: { service_key: selectedService, distance_km: Math.round(distanceKm * 10) / 10 },
    }).catch(() => null);
    setPromoChecking(false);
    if (res && res.ok) setPromoCheck(res.data);
  }

  function voucherEntry(promo) {
    const serverEntry = promoCheck?.promos?.find((e) => e.promo_id === promo.id) || null;
    const clientApplies = fare != null && promoAppliesToService(promo, selectedService) && promoMeetsMinOrder(promo, fare);
    return {
      promo,
      applies: promoAppliesToService(promo, selectedService),
      // Dari Beranda tarif belum diketahui: voucher yang berlaku
      // untuk layanan ini tetap bisa dipilih, diterapkan saat
      // tarif rute diketahui (dan dilepas otomatis bila min.
      // order tidak terpenuhi).
      eligible: serverEntry ? serverEntry.eligible
        : fare == null ? promoAppliesToService(promo, selectedService) : clientApplies,
      discount: serverEntry?.eligible ? serverEntry.discount_amount : clientApplies ? calculateDiscount(promo, fare).discount : 0,
      reason: serverEntry?.reason || null,
    };
  }

  function tryUsePromo(promo) {
    const entry = voucherEntry(promo);
    if (entry.eligible) {
      setPromoId(promo.id);
      setVoucherOpen(false);
      return;
    }
    // Voucher bisa dipakai bila ganti ke Cepat tab ini (min tarif
    // terpenuhi di Cepat tapi tidak di Hemat) -> sheet ganti layanan.
    const cepat = servicesForTab(tab).find((s) => s.tier === "cepat");
    const cepatFare = fares[cepat.id];
    if (selectedService !== cepat.id && cepatFare != null
      && promoAppliesToService(promo, cepat.id) && promoMeetsMinOrder(promo, cepatFare)) {
      setPendingPromo({ promo, targetService: cepat.id });
      setSheet("switch");
    }
  }

  async function onSubmit() {
    if (submitLock.current || createdOrderId) return;
    if (!pickup || !destination || distanceKm == null || tooFar || total == null) return;
    submitLock.current = true;
    setSubmitting(true);
    setSubmitError("");
    try {
      const result = await submitTbkOrder({
        pickup, destination, stops,
        serviceId: selectedService,
        paymentMethod,
        promoId: promoApplies ? promoId : null,
        scheduledAt: scheduledAt ? scheduledAt.toISOString() : null,
        distanceKm,
        durationMin: route?.durationMin ?? null,
      });
      const orderId = result?.order?.id;
      if (!orderId) throw new Error("no-order");
      setCreatedOrderId(orderId);
      if (result.scheduled) {
        showNotice(tt("tbk.scheduledDone"));
        router.push("/dashboard/aktivitas");
        return;
      }
      // Sesudah order: tetap di peta mencari driver pola video
      // (Andrea 20:05 WIB) — BUKAN diarahkan ke Aktivitas.
      setSearching({ orderId, dispatchFailed: Boolean(result.dispatchError) });
      setScreen("searching");
    } catch (err) {
      setSubmitError(err?.message && err.message !== "no-order" ? err.message : tt("tbk.orderFailed"));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  function onTarget() {
    // Tombol target = kamera kembali ke seluruh rute SEKALI.
    // GPS diperbarui diam-diam hanya bila benar-benar berpindah
    // >75 m dari titik jemput sekarang; jitter GPS tidak mengubah
    // jemput, tidak menghitung ulang rute, dan tidak ada flyTo
    // jemput yang bergantian zoom dengan fit rute (20:22 WIB).
    setRefitNonce(Date.now());
    locatePrecise(tt("tbk.myLocation")).then((res) => {
      if (!res?.place) return;
      savePrecisePickup(res.place, res.accuracy);
      const cur = pickupRef.current;
      if (cur && distanceMeters(
        { lat: cur.lat, lon: cur.lng },
        { lat: res.place.lat, lon: res.place.lon },
      ) <= 75) return;
      setPickup({
        address: res.place.label || "", label: res.place.short || res.place.label || "",
        lat: res.place.lat, lng: res.place.lon, mine: true, accuracy: res.accuracy,
      });
    }).catch(() => {});
  }

  if (!authed) return null;

  const firstName = (userName || "").trim().split(/\s+/)[0] || "";
  const hour = new Date().getHours();
  const greetKey = hour < 4 ? "tbk.greetNight" : hour < 11 ? "tbk.greetMorning" : hour < 15 ? "tbk.greetNoon" : hour < 19 ? "tbk.greetAfternoon" : "tbk.greetNight";

  return (
    <div className={`tbk-app${dark ? " tbk-dark" : ""}`}>
      {screen === "home" && (
        <HomeScreen
          tt={tt} lang={lang} dark={dark} tab={tab}
          firstName={firstName} greetKey={greetKey} hour={hour}
          pickup={pickup} pickupLocating={pickupLocating}
          recentPlaces={recentPlaces} savedPlaces={savedPlaces}
          onBookmark={toggleBookmark}
          onPickPlace={(p) => { rememberPlace(p); setDestination(placeOf(p)); setScreen("setpickup"); }}
          homePlace={savedByCategory("Rumah")}
          officePlace={savedByCategory("Kantor")}
          onBack={() => router.push("/beranda")}
          onSearch={() => { setSearchMode("dest"); setScreen("search"); }}
          onSetPickup={() => setScreen("setpickup")}
          onPickRecent={pickRecent}
          onSaveChip={(cat) => {
            const existing = savedByCategory(cat);
            if (existing) pickRecent(existing);
            else { setSearchMode(cat === "Rumah" ? "save-home" : "save-office"); setScreen("search"); }
          }}
          onVoucher={openVoucher}
        />
      )}
      {screen === "search" && (
        <SearchScreen
          tt={tt} mode={searchMode} pickup={pickup}
          recentPlaces={recentPlaces} savedPlaces={savedPlaces}
          onBack={() => setScreen(destination && searchMode !== "dest" ? "service"
            : searchMode === "pickup" && !destination ? "setpickup" : "home")}
          onSelect={onSelectPlace}
          onUseMap={() => setScreen("setpickup")}
        />
      )}
      {screen === "setpickup" && (
        <SetPickupScreen
          tt={tt} dark={dark} pickup={pickup} pickupLocating={pickupLocating}
          onBack={() => setScreen(destination ? "service" : "home")}
          onEdit={() => { setSearchMode("pickup"); setScreen("search"); }}
          onNote={() => showNotice(tt("tbk.noteUnavailable"))}
          onConfirm={(p) => {
            const sameSpot = pickup
              && Number(pickup.lat).toFixed(4) === Number(p.lat).toFixed(4)
              && Number(pickup.lng).toFixed(4) === Number(p.lng).toFixed(4);
            if (!sameSpot) setPickup(p);
            rememberPlace(p);
            if (destination) goService();
            else { setSearchMode("dest"); setScreen("search"); }
          }}
        />
      )}
      {screen === "service" && (
        <ServiceScreen
          tt={tt} lang={lang} dark={dark} tab={tab}
          pickup={pickup} destination={destination} stops={stops}
          route={route} routeState={routeState} quotesState={quotesState}
          selectedService={selectedService}
          onSelectService={setSelectedService}
          onSwitchTab={switchTab}
          tabSkeleton={tabSkeleton}
          priceFor={priceFor}
          total={total} discount={discount} pointsEarn={pointsEarn}
          paymentMethod={paymentMethod} walletBalance={walletBalance}
          voucherPillLabel={voucherPillLabel}
          promoApplied={promoApplies ? appliedPromo : null}
          scheduledAt={scheduledAt}
          submitting={submitting} submitError={submitError} createdOrderId={createdOrderId}
          tooFar={tooFar}
          refitNonce={refitNonce} focusPoint={focusPoint}
          onBack={() => setScreen("home")}
          onEditPickup={() => { setSearchMode("pickup"); setScreen("search"); }}
          onEditDest={() => { setSearchMode("dest"); setScreen("search"); }}
          onAddStop={() => { if (stops.length < MAX_STOPS) { setSearchMode("stop"); setScreen("search"); } }}
          onRemoveStop={(i) => setStops((prev) => prev.filter((_, j) => j !== i))}
          onSplit={() => setSheet("split")}
          onTripType={() => setSheet("triptype")}
          onTarget={onTarget}
          onPayment={() => setSheet("payment")}
          onVoucher={openVoucher}
          onSchedule={() => setSheet("schedule")}
          onRemoveSchedule={() => setScheduledAt(null)}
          onMore={() => showNotice(tt("tbk.moreOptions"))}
          onRetry={() => loadRouteAndQuotes(true)}
          onSubmit={onSubmit}
          onViewActivity={() => router.push("/dashboard/aktivitas")}
        />
      )}

      {screen === "searching" && searching && (
        <SearchingDriverScreen
          orderId={searching.orderId}
          pickup={pickup}
          destination={destination}
          chipLabel={tab === "car"
            ? (selectedService === "xl" ? lang === "en" ? "T-Car XL \u00b7 6 passengers" : "T-Car XL \u00b7 6 penumpang" : lang === "en" ? "T-Car \u00b7 4 passengers" : "T-Car \u00b7 4 penumpang")
            : (selectedService === "bike_comfort" ? "T-Bike Comfort" : "T-Bike")}
          vehicleKind={tab === "car" ? "car" : "motor"}
          paymentLabel={paymentMethod}
          total={total}
          discount={discount}
          appFee={APP_FEE}
          points={pointsEarn}
          dark={dark}
          dispatchFailed={searching.dispatchFailed}
          onRetryDispatch={async () => {
            const r = await apiFetch("/dispatch", { method: "POST", headers: customerHeaders(), body: { order_id: searching.orderId } }).catch(() => null);
            if (r?.ok) setSearching((prev) => ({ ...prev, dispatchFailed: false }));
          }}
          onAssigned={(o) => router.push(`/dashboard/aktivitas?order=${encodeURIComponent(o.id)}`)}
          onGoHome={() => router.push("/beranda")}
        />
      )}

      {voucherOpen && (
        <VoucherPage
          tt={tt} lang={lang} tab={tab} selectedService={selectedService}
          entries={PROMOS.map(voucherEntry)}
          promoId={promoId} checking={promoChecking}
          onBack={() => setVoucherOpen(false)}
          onUse={tryUsePromo}
          onRemove={() => setPromoId(null)}
        />
      )}

      {sheet === "payment" && (
        <PaymentSheet
          tt={tt} paymentMethod={paymentMethod} primaryPayment={primaryPayment}
          walletBalance={walletBalance} pointsBalance={pointsBalance}
          saldoInsufficient={saldoInsufficient} total={total}
          onClose={() => setSheet(null)}
          onSelect={(m) => { setPaymentMethod(m); setSheet(null); }}
          onMakePrimary={(m) => {
            setPrimaryPayment(m);
            savePrimaryPayment(m);
            setPaymentMethod(m);
            setSheet(null);
          }}
          onTopUp={() => router.push("/dashboard/dompet")}
        />
      )}
      {sheet === "schedule" && (
        <ScheduleSheetTbk
          tt={tt} lang={lang} initial={scheduledAt}
          paymentMethod={paymentMethod}
          onClose={() => setSheet(null)}
          onSet={(d) => { setScheduledAt(d); setSheet(null); }}
          onRemove={() => { setScheduledAt(null); setSheet(null); }}
        />
      )}
      {sheet === "triptype" && (
        <TripTypeSheet tt={tt} onClose={() => setSheet(null)} />
      )}
      {sheet === "split" && (
        <div className="tbk-scrim" onClick={() => setSheet(null)}>
          <div className="tbk-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="tbk-handle" />
            <h2>{tt("tbk.splitTitle")}</h2>
            <p>{tt("tbk.splitBody")}</p>
            <button type="button" className="tbk-sheet-btn" onClick={() => setSheet(null)}>{tt("tbk.close")}</button>
          </div>
        </div>
      )}
      {sheet === "switch" && pendingPromo && (
        <div className="tbk-scrim" onClick={() => setSheet(null)}>
          <div className="tbk-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="tbk-handle" />
            <h2>{tt("tbk.switchTitle")}</h2>
            <p>{tt("tbk.switchBody", { service: tab === "bike" ? "T-Bike CEPAT" : "T-Car CEPAT" })}</p>
            <button type="button" className="tbk-sheet-btn tbk-sheet-btn--ghost" onClick={() => setSheet(null)}>{tt("tbk.cancel")}</button>
            <button
              type="button" className="tbk-sheet-btn"
              onClick={() => {
                setSelectedService(pendingPromo.targetService);
                setPromoId(pendingPromo.promo.id);
                setPendingPromo(null);
                setSheet(null);
                setVoucherOpen(false);
              }}
            >{tt("tbk.switchYes")}</button>
          </div>
        </div>
      )}
      {notice ? <div className={`tbk-toast${screen === "service" ? " tbk-toast--service" : ""}`} role="status">{notice}</div> : null}
    </div>
  );
}

// ---------- Layar 1: Mau pergi ----------
// Geometri + ilustrasi persis pratinjau final: hero langit/bukit
// per waktu (pagi-siang day, sore dusk, malem night), kampanye
// YUK t-bike/t-car HEMAT, banner voucher menimpa -66, kartu utama
// -20 berisi peta mini + cari inline + chip simpan + riwayat.
function HomeScreen({ tt, lang, dark, tab, firstName, greetKey, hour, pickup, pickupLocating, recentPlaces, savedPlaces, onBookmark, onPickPlace, homePlace, officePlace, onBack, onSearch, onSetPickup, onPickRecent, onSaveChip, onVoucher }) {
  const scrollRef = useRef(null);
  const pullRef = useRef({ startY: null, dy: 0 });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const seqRef = useRef(0);
  const promo = PROMOS[0];
  const heroKind = hour >= 15 && hour < 19 ? "dusk" : hour >= 4 && hour < 15 ? "day" : "night";

  // Cari tujuan inline seperti pratinjau: ketikan menyaring daftar
  // di kartu yang sama (hasil TomTom asli, bukan pindah layar).
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) { setResults([]); setSearching(false); setSearched(false); return undefined; }
    setSearching(true);
    const seq = ++seqRef.current;
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      geocodeAddress(q, ctrl.signal).then((r) => {
        if (seqRef.current !== seq) return;
        setResults((r || []).map((x) => ({ ...x, address: (x.address || "").replace(`${x.name}, `, "") })));
        setSearching(false);
        setSearched(true);
      }).catch(() => {
        if (seqRef.current !== seq) return;
        setResults([]);
        setSearching(false);
        setSearched(true);
      });
    }, 350);
    return () => { clearTimeout(id); ctrl.abort(); };
  }, [query]);

  function onTouchStart(e) {
    if (scrollRef.current && scrollRef.current.scrollTop <= 0) {
      pullRef.current = { startY: e.touches[0].clientY, dy: 0 };
    } else pullRef.current.startY = null;
  }
  function onTouchMove(e) {
    const p = pullRef.current;
    if (p.startY == null || !scrollRef.current) return;
    const dy = e.touches[0].clientY - p.startY;
    if (dy > 0 && scrollRef.current.scrollTop <= 0) {
      p.dy = Math.min(64, dy * 0.45); // tarik turun elastis
      scrollRef.current.style.setProperty("--pull", `${p.dy}px`);
      scrollRef.current.classList.add("pulling");
    }
  }
  function onTouchEnd() {
    if (!scrollRef.current) return;
    const el = scrollRef.current;
    const wasPulling = el.classList.contains("pulling");
    el.classList.remove("pulling");
    if (wasPulling) {
      el.classList.add("pull-settle");
      setTimeout(() => el.classList.remove("pull-settle"), 480);
    }
    el.style.setProperty("--pull", "0px");
    pullRef.current.startY = null;
  }

  const isSaved = (p) => savedPlaces.some((x) => x.address === p.address
    && Math.abs(x.lat - p.lat) < 1e-6 && Math.abs(x.lng - p.lng) < 1e-6);
  const q = query.trim().toLowerCase();
  const shownRecent = q && q.length < 3
    ? recentPlaces.filter((p) => `${p.label} ${p.address}`.toLowerCase().includes(q))
    : recentPlaces;

  const histRow = (p, key, onPick) => {
    const name = (p.label || p.address).split(",")[0];
    const saved = isSaved(p);
    return (
      <div className="tbk-hist-row" key={key}>
        <button type="button" className="tbk-hist-item" onClick={() => onPick(p)}>
          <span className="tbk-hist-clock"><Icon name="clock" size={16} /></span>
          <span className="tbk-hist-txt"><b>{name}</b><span>{p.address}</span></span>
        </button>
        <button
          type="button" className={`tbk-bookmark${saved ? " saved" : ""}`}
          aria-label={tt("tbk.savePlace", { name })} aria-pressed={saved}
          onClick={() => onBookmark(p)}
        >
          <Icon name="bookmark" size={19} />
        </button>
      </div>
    );
  };

  return (
    <div className="tbk-home" ref={scrollRef} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <header className={`tbk-hero tbk-hero--${heroKind}`}>
        <svg className="tbk-hero-sky" viewBox="0 0 402 330" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
          {heroKind === "night" ? (
            <g>
              <g fill="#fff"><circle cx="52" cy="26" r="1.8" /><circle cx="128" cy="44" r="1.4" /><circle cx="216" cy="20" r="1.8" />
                <circle cx="300" cy="50" r="1.4" /><circle cx="368" cy="30" r="1.7" /><circle cx="172" cy="66" r="1.3" /><circle cx="338" cy="78" r="1.3" /></g>
              <path d="M118 18a17 17 0 1 0 12 29 13.5 13.5 0 1 1-12-29Z" fill="#fff" />
            </g>
          ) : (
            <g>
              <circle cx="118" cy="34" r="26" fill="#FFE9A8" opacity=".55" />
              <circle cx="118" cy="34" r="16" fill="#FFD66B" />
              <g fill="#fff" opacity=".92"><ellipse cx="56" cy="52" rx="24" ry="9" /><ellipse cx="72" cy="45" rx="17" ry="8" />
                <ellipse cx="322" cy="42" rx="27" ry="10" /><ellipse cx="340" cy="35" rx="18" ry="8" />
                <ellipse cx="238" cy="72" rx="20" ry="7" /></g>
            </g>
          )}
          <path fill="#0A2C63" opacity=".85" d="M0 168V104h24V78h18v26h13V62h22v42h15V88h20v16h16V70h24v34h14V92h22v12h15V76h23v28h14V90h21v14h16V66h22v38h14V84h20v20h18v64Z" />
          <g fill="#FFD66B" opacity=".9"><rect x="30" y="92" width="4" height="5" /><rect x="68" y="78" width="4" height="5" />
            <rect x="140" y="86" width="4" height="5" /><rect x="188" y="100" width="4" height="5" /><rect x="240" y="90" width="4" height="5" />
            <rect x="296" y="98" width="4" height="5" /><rect x="344" y="82" width="4" height="5" /></g>
        </svg>
        <div className="tbk-hero-hill" aria-hidden="true" />
        <button type="button" className="tbk-chip-back tbk-hero-back" onClick={onBack} aria-label={tt("tbk.back")}>
          <Icon name="back" size={21} />
        </button>
        <div className="tbk-campaign" aria-hidden="true">
          <svg viewBox="0 0 370 118">
            <g>
              <circle cx="86" cy="30" r="10" fill="#F2C49B" />
              <path d="M76 28a10 10 0 0 1 20 0l-2-9a12 8 0 0 0-16 0Z" fill="#16233C" />
              <path d="M78 42h16l3 34H75Z" fill="#1273D6" />
              <path d="M79 46 62 30l6-6 14 13Z" fill="#1273D6" />
              <circle cx="63" cy="26" r="5" fill="#F2C49B" />
              <path d="M94 46l13 12-4 6-12-10Z" fill="#0E63D8" />
              <path d="M78 76l-3 30h8l4-24 5 24h8l-4-30Z" fill="#16233C" />
              <rect x="71" y="104" width="13" height="5" rx="2.5" fill="#fff" />
              <rect x="91" y="104" width="13" height="5" rx="2.5" fill="#fff" />
            </g>
            <text x="185" y="72" textAnchor="middle" fontFamily="-apple-system,'SF Pro Display',Arial,sans-serif"
              fontSize="62" fontWeight="900" letterSpacing="1" fill="#fff"
              stroke="rgba(255,255,255,.35)" strokeWidth="6" paintOrder="stroke">{tt("tbk.campaign")}</text>
            <g transform="rotate(-3 150 92)">
              <rect x="116" y="80" width="66" height="23" rx="11.5" fill="#fff" />
              <text x="149" y="96" textAnchor="middle" fontSize="14" fontWeight="800" fill="#1273D6"
                fontFamily="-apple-system,Arial,sans-serif">{tab === "car" ? "t-car" : "t-bike"}</text>
            </g>
            <g transform="rotate(-6 222 90)">
              <path d="M184 78h80l-7 23h-80Z" fill="#0B2A5B" />
              <text x="223" y="95" textAnchor="middle" fontSize="14.5" fontWeight="900" letterSpacing="1.5"
                fill="#fff" fontFamily="-apple-system,Arial,sans-serif">{tt("tbk.campaignSub")}</text>
            </g>
            <g>
              <circle cx="282" cy="96" r="13" fill="#16233C" /><circle cx="282" cy="96" r="6" fill="#C9D6E8" />
              <circle cx="340" cy="96" r="13" fill="#16233C" /><circle cx="340" cy="96" r="6" fill="#C9D6E8" />
              <path d="M282 96 300 70h16l10 14 14 12-8 3h-14l-9-13h-13l-8 10Z" fill="#fff" />
              <path d="M324 52l12 18 8 26h-9l-12-26Z" fill="#DFF2FF" />
              <rect x="292" y="62" width="26" height="8" rx="4" fill="#0B2A5B" />
              <circle cx="306" cy="34" r="10" fill="#F2C49B" />
              <path d="M295 34a11 11 0 0 1 22 0Z" fill="#1B9BFF" />
              <path d="M300 45l-5 20h12l5-13 11 6 4-7-13-8Z" fill="#0E63D8" />
            </g>
          </svg>
        </div>
        <p className="tbk-hero-sub">{tt(greetKey, { name: firstName })}</p>
        <h1 className="tbk-hero-greet">{tt("tbk.wantGo", { name: firstName })}</h1>
      </header>

      <button type="button" className="tbk-home-voucher" onClick={onVoucher}>
        <span className="tbk-home-voucher-icon">
          <svg width="24" height="24" viewBox="0 0 96 68" aria-hidden="true">
            <circle cx="20" cy="54" r="11" fill="#16233C" /><circle cx="78" cy="54" r="11" fill="#16233C" />
            <path d="M20 54 36 34h14l10 12 18 8-6 2H58L46 42H34L26 54Z" fill="#1B9BFF" />
            <path d="M62 22l10 14 8 18h-8L62 34Z" fill="#274BA7" />
            <rect x="30" y="28" width="24" height="7" rx="3.5" fill="#17356E" />
            <circle cx="46" cy="12" r="7" fill="#F2C49B" /><path d="M39 12a7 7 0 0 1 14 0Z" fill="#274BA7" />
            <path d="M42 19l-4 12h10l4-8 8 4 3-5-10-6Z" fill="#274BA7" />
          </svg>
        </span>
        <span className="tbk-home-voucher-body">
          <strong>{lang === "en" ? promo.title_en : promo.title} {tt("tbk.voucherFor", { service: lang === "en" ? promo.serviceLabel_en : promo.serviceLabel }).replace(/^Buat/, "buat").replace(/^For/, "for")}</strong>
          <small>{tt("tbk.bannerSub", { min: formatRupiah(promo.minOrder) })}</small>
        </span>
        <Icon name="chevron" size={20} />
      </button>

      <main className="tbk-main-card">
        <div className="tbk-home-map" onClick={onSetPickup} role="button" tabIndex={0} aria-label={tt("tbk.setPickup")}>
          <div className="tbk-home-map-inner">
            <TomTomMap
              pickup={pickup ? { lat: pickup.lat, lon: pickup.lng, label: pickup.label } : null}
              dest={null} route={null} height={150} dark={dark} hideControls oneFingerPan pinStyle="dot"
              accuracyCircle={pickup?.mine && pickup.accuracy ? { lat: pickup.lat, lon: pickup.lng, radiusM: pickup.accuracy } : null}
            />
          </div>
        </div>

        <form
          className="tbk-search-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (results.length) {
              const r = results[0];
              onPickPlace({ address: r.label, label: r.short || r.label, lat: r.lat, lng: r.lon });
            }
          }}
        >
          <span className="tbk-pin-dot" aria-hidden="true" />
          <input
            value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder={tt("tbk.searchDest")} autoComplete="off" aria-label={tt("tbk.searchDest")}
          />
          <Icon name="search" size={21} />
        </form>

        <div className="tbk-save-chips">
          <button type="button" onClick={() => onSaveChip("Rumah")}>
            <Icon name="home" size={17} /> {homePlace ? tt("tbk.savedHome") : tt("tbk.saveHome")}
          </button>
          <button type="button" onClick={() => onSaveChip("Kantor")}>
            <Icon name="briefcase" size={17} /> {officePlace ? tt("tbk.savedOffice") : tt("tbk.saveOffice")}
          </button>
        </div>

        <section className="tbk-history">
          {searching && <p className="tbk-no-result">{tt("tbk.searching")}</p>}
          {!searching && searched && results.length === 0 && (
            <p className="tbk-no-result">{tt("tbk.noResults")}</p>
          )}
          {!searching && results.map((r, i) => histRow(
            { address: r.label, label: r.short || r.label, lat: r.lat, lng: r.lon },
            `r-${r.lat}-${r.lon}-${i}`, onPickPlace,
          ))}
          {results.length === 0 && !searched && shownRecent.length === 0 && (
            <p className="tbk-no-result">{q ? tt("tbk.noResults") : tt("tbk.recentEmpty")}</p>
          )}
          {results.length === 0 && !searched
            && shownRecent.slice(0, 5).map((p, i) => histRow(p, `h-${p.address}-${i}`, onPickRecent))}
        </section>
      </main>
    </div>
  );
}

// ---------- Layar pencarian alamat ----------
function SearchScreen({ tt, mode, pickup, recentPlaces, savedPlaces, onBack, onSelect, onUseMap }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const seqRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) { setResults([]); setSearching(false); setSearched(false); return undefined; }
    setSearching(true);
    const seq = ++seqRef.current;
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      geocodeAddress(q, ctrl.signal).then((r) => {
        if (seqRef.current !== seq) return;
        setResults((r || []).map((x) => ({ ...x, address: (x.address || "").replace(`${x.name}, `, "") })));
        setSearching(false);
        setSearched(true);
      }).catch(() => {
        if (seqRef.current !== seq) return;
        setResults([]);
        setSearching(false);
        setSearched(true);
      });
    }, 350);
    return () => { clearTimeout(id); ctrl.abort(); };
  }, [query]);

  const title = mode === "pickup" ? tt("tbk.searchPickup") : mode === "stop" ? tt("tbk.searchStop") : tt("tbk.searchDest");
  const distLabel = (p) => {
    if (!pickup) return "";
    const m = distanceMeters({ lat: pickup.lat, lon: pickup.lng }, { lat: p.lat, lon: p.lng ?? p.lon });
    if (!Number.isFinite(m)) return "";
    return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;
  };

  return (
    <div className="tbk-search">
      <div className="tbk-search-head">
        <button type="button" className="tbk-chip-back" onClick={onBack} aria-label={tt("tbk.back")}><Icon name="back" size={21} /></button>
        <div className="tbk-search-input">
          <span className="tbk-pin-dot" aria-hidden="true" />
          <input
            autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder={title} aria-label={title}
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label={tt("tbk.close")}><Icon name="x" size={16} /></button>
          ) : null}
        </div>
      </div>
      {(mode === "pickup" || mode === "dest") && (
        <button type="button" className="tbk-search-maprow" onClick={onUseMap}>
          <span className="tbk-hist-clock"><Icon name="clock" size={16} /></span>
          <strong>{tt("tbk.useMap")}</strong>
          <Icon name="chevron" size={17} />
        </button>
      )}
      <div className="tbk-search-list">
        {searching && <p className="tbk-search-note">{tt("tbk.searching")}</p>}
        {!searching && searched && results.length === 0 && <p className="tbk-search-note">{tt("tbk.noResults")}</p>}
        {results.map((r, i) => (
          <button type="button" key={`${r.lat}-${r.lon}-${i}`} className="tbk-search-row-item"
            onClick={() => onSelect({ address: r.label, label: r.short || r.label, lat: r.lat, lng: r.lon })}>
            <span className="tbk-hist-clock"><Icon name="clock" size={16} /></span>
            <span className="tbk-hist-txt">
              <strong>{(r.short || r.label).split(",")[0]}</strong>
              <small>{r.label}</small>
            </span>
            <span className="tbk-search-dist">{distLabel(r)}</span>
          </button>
        ))}
        {query.trim().length < 3 && (
          <>
            {savedPlaces.length > 0 && <h3 className="tbk-search-sec">{tt("tbk.savedPlaces")}</h3>}
            {savedPlaces.map((p, i) => (
              <button type="button" key={`s-${i}`} className="tbk-search-row-item" onClick={() => onSelect(p)}>
                <span className="tbk-hist-clock"><Icon name={p.category === "Kantor" ? "briefcase" : "home"} size={16} /></span>
                <span className="tbk-hist-txt"><strong>{p.name || p.label}</strong><small>{p.address}</small></span>
                <span className="tbk-search-dist">{distLabel(p)}</span>
              </button>
            ))}
            {recentPlaces.length > 0 && <h3 className="tbk-search-sec">{tt("tbk.recentTitle")}</h3>}
            {recentPlaces.slice(0, 5).map((p, i) => (
              <button type="button" key={`r-${i}`} className="tbk-search-row-item" onClick={() => onSelect(p)}>
                <span className="tbk-hist-clock"><Icon name="clock" size={16} /></span>
                <span className="tbk-hist-txt"><strong>{(p.label || p.address).split(",")[0]}</strong><small>{p.address}</small></span>
                <span className="tbk-search-dist">{distLabel(p)}</span>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Layar 2: Set lokasi jemput ----------
function SetPickupScreen({ tt, dark, pickup, pickupLocating, onBack, onEdit, onNote, onConfirm }) {
  const [center, setCenter] = useState(pickup ? { lat: pickup.lat, lng: pickup.lng } : null);
  const [label, setLabel] = useState(pickup?.label || pickup?.address || "");
  const [address, setAddress] = useState(pickup?.address || "");
  const [focusNonce, setFocusNonce] = useState(0);
  const timerRef = useRef(null);
  const geocodedForRef = useRef("");
  const movedRef = useRef(false);

  const applyReverse = useCallback((lat, lng) => {
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (geocodedForRef.current === key) return;
    geocodedForRef.current = key;
    reverseGeocode(lat, lng).then((r) => {
      if (!r) return;
      setLabel(r.short || r.label || "");
      setAddress(r.label || "");
    }).catch(() => {});
  }, []);

  // Titik GPS siap (mount atau baru tiba): tombol langsung aktif dan
  // nama jalan dicari saat itu juga — tanpa wajib menggeser peta.
  useEffect(() => {
    if (!pickup || movedRef.current) return;
    setCenter({ lat: pickup.lat, lng: pickup.lng });
    if (pickup.label && pickup.label !== tt("tbk.myLocation")) {
      setLabel(pickup.label);
      setAddress(pickup.address || pickup.label);
    } else {
      applyReverse(pickup.lat, pickup.lng);
    }
    // Hanya geser kamera bila titik tiba SESUDAH mount; mount awal
    // memakai initialCenter peta (tanpa kedip zoom blur).
    if (center && (Math.abs(center.lat - pickup.lat) > 1e-6 || Math.abs(center.lng - pickup.lng) > 1e-6)) {
      setFocusNonce(Date.now());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickup]);

  function onMoveEnd(c) {
    setCenter(c);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      movedRef.current = true;
      applyReverse(c.lat, c.lng);
    }, 450);
  }

  const shownLabel = label && label !== tt("tbk.myLocation") ? label : "";
  return (
    <div className="tbk-setpickup">
      <div className="tbk-map-full">
        <TomTomMap
          pickup={null} dest={null} route={null} height="100%" dark={dark}
          hideControls oneFingerPan preserveCamera cameraKey="setpickup"
          initialCenter={center ? { lat: center.lat, lon: center.lng } : null}
          initialZoom={15.5}
          focusPoint={center && focusNonce ? { lat: center.lat, lon: center.lng, nonce: focusNonce } : null}
          accuracyCircle={pickup?.mine && pickup.accuracy ? { lat: pickup.lat, lon: pickup.lng, radiusM: pickup.accuracy } : null}
          onMoveEnd={onMoveEnd}
        />
      </div>
      <div className="tbk-center-pin" aria-hidden="true">
        <span className="tbk-center-pin-dot"><Icon name="nav" size={25} /></span>
        <span className="tbk-center-pin-stem" />
      </div>
      <div className="tbk-setpickup-sheet">
        <button type="button" className="tbk-chip-back tbk-setpickup-back" onClick={onBack} aria-label={tt("tbk.back")}>
          <Icon name="back" size={21} />
        </button>
        <div className="tbk-setpickup-head">
          <h2>{tt("tbk.setPickup")}</h2>
          <button type="button" className="tbk-edit-btn" onClick={onEdit}>{tt("tbk.edit")}</button>
        </div>
        <div className="tbk-setpickup-card">
          <span className="tbk-setpickup-up"><Icon name="nav" size={21} /></span>
          <span className="tbk-setpickup-body">
            <strong>{shownLabel || (pickupLocating && !center ? tt("tbk.locating") : tt("tbk.myLocation"))}</strong>
            <small>{address && address !== shownLabel ? address : "\u00a0"}</small>
          </span>
          <button type="button" className="tbk-note-btn" onClick={onNote} aria-label={tt("tbk.noteUnavailable")}>
            <Icon name="note" size={27} />
          </button>
        </div>
        <button
          type="button" className="tbk-cta" disabled={!center}
          onClick={() => center && onConfirm({
            address: address || shownLabel || tt("tbk.myLocation"),
            label: shownLabel || address || tt("tbk.myLocation"),
            lat: center.lat, lng: center.lng,
            mine: Boolean(pickup?.mine && Math.abs(center.lat - pickup.lat) < 1e-6 && Math.abs(center.lng - pickup.lng) < 1e-6),
            accuracy: pickup?.accuracy ?? null,
          })}
        >{tt("tbk.confirmPickup")}</button>
      </div>
    </div>
  );
}

// ---------- Layar 3: peta rute + sheet layanan ----------
// Gesture hasil 6 putaran koreksi Andrea di pratinjau — jangan
// regresi: sheet tinggi tetap, seret hanya translateY 1:1, batas
// atas keras di bawah kartu alamat+banner, dasar menempel footer
// (sheet meluncur di belakang footer), tanpa karet/melar/dobel/
// pantulan, snap 220ms tanpa overshoot, kunci sumbu 10px, seretan
// tidak bocor jadi klik.
function ServiceScreen(props) {
  const {
    tt, lang, dark, tab, pickup, destination, stops, route, routeState, quotesState,
    selectedService, onSelectService, onSwitchTab, tabSkeleton, priceFor,
    total, discount, pointsEarn, paymentMethod, walletBalance, voucherPillLabel, promoApplied, scheduledAt,
    submitting, submitError, createdOrderId, tooFar, refitNonce, focusPoint,
    onBack, onEditPickup, onEditDest, onAddStop, onRemoveStop, onSplit, onTripType, onTarget,
    onPayment, onVoucher, onSchedule, onRemoveSchedule, onMore, onRetry, onSubmit, onViewActivity,
  } = props;

  const sheetRef = useRef(null);
  const topRef = useRef(null);
  const card1Ref = useRef(null);
  const card2Ref = useRef(null);
  const tabsRef = useRef(null);
  const dragRef = useRef(null);
  const scrollRef = useRef(null);
  const tariffRef = useRef(null);
  const chipsRef = useRef(null);
  const dimRef = useRef(null);
  const sheetTopRef = useRef(190);
  const measuredRef = useRef(null);
  const [midVisibleH, setMidVisibleH] = useState(330);
  const [sheetTop, setSheetTop] = useState(190);
  const [contentH, setContentH] = useState(null);
  const [footerH, setFooterH] = useState(142);
  const [vh, setVh] = useState(844);
  useEffect(() => {
    const apply = () => setVh(Math.round(window.visualViewport?.height || window.innerHeight));
    apply();
    window.addEventListener("resize", apply);
    window.visualViewport?.addEventListener("resize", apply);
    return () => {
      window.removeEventListener("resize", apply);
      window.visualViewport?.removeEventListener("resize", apply);
    };
  }, []);
  const footerRef = useRef(null);
  const gestureRef = useRef(null);
  const posRef = useRef(null); // translateY saat ini
  const detentRef = useRef("mid");

  const services = servicesForTab(tab);
  const cepat = services.find((s) => s.tier === "cepat");
  const hemat = services.find((s) => s.tier === "hemat");
  const second = services.find((s) => s.tier === "second");

  // Ukur blok atas (kartu alamat + banner) -> batas atas sheet.
  useEffect(() => {
    const el = topRef.current;
    if (!el) return undefined;
    const measure = () => {
      const v = el.getBoundingClientRect().bottom + 10;
      sheetTopRef.current = v;
      setSheetTop(v);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [tab, stops.length]);

  useEffect(() => {
    const el = footerRef.current;
    if (!el) return undefined;
    const measure = () => setFooterH(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scheduledAt, submitError]);

  // Tinggi isi nyata sheet (handle+tab+kartu+catatan tarif).
  // Sheet TIDAK boleh setinggi ruang alamat->footer: di layar
  // tinggi isi lebih pendek dari ruangnya dan sisa ruang harus
  // tetap peta terlihat, bukan putih kosong (laporan Andrea
  // 12 Des 18:04 WIB). Diukur dari anak-anak scroll karena
  // scrollHeight ikut tinggi sheet yang sedang terpasang.
  useLayoutEffect(() => {
    const drag = dragRef.current;
    const tabs = tabsRef.current;
    const scroll = scrollRef.current;
    const tariff = tariffRef.current;
    if (!drag || !tabs || !scroll || !tariff) return;
    const cs = getComputedStyle(scroll);
    let h = drag.offsetHeight + tabs.offsetHeight + tariff.offsetHeight
      + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    for (const child of scroll.children) {
      const ccs = getComputedStyle(child);
      h += child.offsetHeight + parseFloat(ccs.marginTop) + parseFloat(ccs.marginBottom);
    }
    h = Math.ceil(h);
    setContentH((prev) => (prev != null && Math.abs(prev - h) <= 1 ? prev : h));
  });

  // Geometri sheet persis pratinjau: dasar sheet menempel footer,
  // tinggi = min(tinggi isi nyata, ruang bawah kartu alamat
  // sampai footer), posisi atas transform 0, tengah CEPAT+HEMAT
  // utuh + kartu kedua terpotong, peek tab+awal kartu.
  const detents = useCallback(() => {
    const sheet = sheetRef.current;
    if (!sheet) return { full: 0, mid: 200, peek: 380, midVisible: 325 };
    const sheetH = sheet.offsetHeight;
    const H = sheetTopRef.current + sheetH + footerH;
    const fullVisible = sheetH / H;
    const half = Math.min(0.385, Math.max(0.16, fullVisible - 0.07));
    const peekFrac = Math.min(0.205, Math.max(0.10, half - 0.07));
    // Tengah: minimal sampai dasar kartu CEPAT/HEMAT + intipan
    // kartu kedua, walau 38,5% layar lebih pendek dari itu.
    const card1 = card1Ref.current;
    const midNeeded = card1 ? card1.offsetTop + card1.offsetHeight + 34 : 0;
    const midVisible = Math.min(
      Math.max(120, sheetH - 48),
      Math.max(half * H, midNeeded),
    );
    const peekVisible = Math.max(90, Math.min(midVisible - 70, peekFrac * H));
    return {
      full: 0,
      mid: Math.max(0, sheetH - midVisible),
      peek: Math.max(0, sheetH - peekVisible),
      midVisible,
    };
  }, [footerH]);

  const applyPos = useCallback((y, animate) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    posRef.current = y;
    sheet.style.transition = animate ? "transform .22s cubic-bezier(.22,1,.36,1)" : "none";
    sheet.style.transform = `translate3d(0, ${y}px, 0)`;
    // Chip kembali/Ganti tipe trip/target bergerak seirama sheet
    // dari posisi tengah dan memudar menuju posisi atas; peta
    // menggelap sampai 48% (pratinjau applySheetPos).
    const d = detents();
    const t = d.mid > 0 ? Math.max(0, Math.min(1, (d.mid - y) / d.mid)) : 0;
    const chips = chipsRef.current;
    if (chips) {
      chips.style.transition = animate ? "transform .22s cubic-bezier(.22,1,.36,1), opacity .22s ease-out" : "none";
      chips.style.transform = `translate3d(0, ${y - d.mid}px, 0)`;
      chips.style.opacity = String(1 - t);
      chips.style.pointerEvents = t > 0.4 ? "none" : "auto";
    }
    if (dimRef.current) dimRef.current.style.opacity = String(t * 0.48);
  }, [detents]);

  function toggleSheet() {
    const d = detents();
    const next = detentRef.current === "full" ? "mid" : detentRef.current === "peek" ? "mid" : "full";
    detentRef.current = next;
    applyPos(d[next], true);
  }

  useEffect(() => {
    const d = detents();
    if (d.midVisible) setMidVisibleH(Math.round(d.midVisible));
  }, [detents, tab, tabSkeleton, sheetTop, contentH]);

  // Posisi awal tengah + sesuaikan saat tab/ukuran berubah (hanya
  // saat menetap, tidak di tengah seretan).
  useEffect(() => {
    if (gestureRef.current?.active) return;
    const d = detents();
    applyPos(d[detentRef.current] ?? d.mid, false);
  }, [detents, sheetTop, tab, tabSkeleton, applyPos, contentH]);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return undefined;

    function onStart(e) {
      const touch = e.touches[0];
      gestureRef.current = {
        active: true, axis: null,
        startX: touch.clientX, startY: touch.clientY,
        startPos: posRef.current ?? detents().mid,
        lastY: touch.clientY, lastT: performance.now(), velocity: 0,
        moved: false, detents: detents(),
      };
    }
    function onMove(e) {
      const g = gestureRef.current;
      if (!g?.active) return;
      const touch = e.touches[0];
      const dx = touch.clientX - g.startX;
      const dy = touch.clientY - g.startY;
      if (!g.axis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        // Horizontal hanya menang bila jelas dominan (pratinjau).
        g.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? "x" : "y";
      }
      g.moved = true;
      if (g.axis === "y") {
        e.preventDefault();
        const d = g.detents || detents();
        const y = Math.min(d.peek, Math.max(d.full, g.startPos + dy)); // batas keras, tanpa karet
        const now = performance.now();
        if (now > g.lastT) g.velocity = (touch.clientY - g.lastY) / (now - g.lastT);
        g.lastY = touch.clientY;
        g.lastT = now;
        applyPos(y, false); // 1:1 mengikuti jari, tinggi tetap
      } else {
        e.preventDefault();
        g.dx = dx;
        // Hanya garis bawah tab yang bergeser (pratinjau).
        const shift = Math.max(-1, Math.min(1, -dx / 160)) * 86;
        tabsRef.current?.style.setProperty("--tabShift", `${shift.toFixed(1)}px`);
      }
    }
    function onEnd() {
      const g = gestureRef.current;
      if (!g?.active) return;
      gestureRef.current = null;
      tabsRef.current?.style.setProperty("--tabShift", "0px");
      if (g.moved) {
        // Klik sintesis sesudah seretan dibuang di mana pun
        // mendaratnya (pratinjau suppressClickUntil global).
        const suppress = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
        document.addEventListener("click", suppress, { capture: true, once: true });
        setTimeout(() => document.removeEventListener("click", suppress, { capture: true }), 350);
      }
      if (g.axis === "x") {
        if ((g.dx || 0) < -40 && tab === "bike") onSwitchTab("car");
        else if ((g.dx || 0) > 40 && tab === "car") onSwitchTab("bike");
        return;
      }
      if (g.axis !== "y") return;
      const d = g.detents || detents();
      const y = posRef.current ?? d.mid;
      const order = ["full", "mid", "peek"];
      const nearest = (v) => order.reduce((best, k) =>
        Math.abs(d[k] - v) < Math.abs(d[best] - v) ? k : best, "mid");
      let target;
      if (Math.abs(g.velocity) > 0.45) {
        // Flick: bergerak SATU detent dari posisi awal seretan,
        // tidak melompat full->peek melewati tengah. Bila jari
        // sudah berhenti dekat detent lain, detent itu yang menang.
        const startIdx = order.indexOf(nearest(g.startPos));
        const stepIdx = Math.min(2, Math.max(0, startIdx + (g.velocity > 0 ? 1 : -1)));
        target = Math.abs(d[order[stepIdx]] - y) <= Math.abs(d[nearest(y)] - y) + 24
          ? order[stepIdx] : nearest(y);
      } else {
        target = nearest(y);
      }
      detentRef.current = target;
      applyPos(d[target], true);
    }

    sheet.addEventListener("touchstart", onStart, { passive: true });
    sheet.addEventListener("touchmove", onMove, { passive: false });
    sheet.addEventListener("touchend", onEnd, { passive: true });
    sheet.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      sheet.removeEventListener("touchstart", onStart);
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", onEnd);
      sheet.removeEventListener("touchcancel", onEnd);
    };
  }, [detents, applyPos, tab, onSwitchTab]);

  const priceRow = (svc) => {
    const p = priceFor(svc.id);
    if (!p && (quotesState === "loading" || routeState === "loading")) {
      return <span className="tbk-price" role="status" aria-label={tt("tbk.calculating")}><span className="tbk-price-skel" /></span>;
    }
    if (!p) return <span className="tbk-price">—</span>;
    return (
      <span className="tbk-price">
        {p.discount > 0 && <s>{formatRupiah(p.original)}</s>}
        <strong>{formatRupiah(p.total)}</strong>
      </span>
    );
  };

  const eta = route?.durationMin != null ? tt("tbk.minutes", { min: route.durationMin }) : "";
  // Label awal tidak menjanjikan Saldo sebelum saldo diketahui cukup.
  const displayMethod = paymentMethod === "Saldo"
    && (walletBalance == null || (total != null && walletBalance < total)) ? "Tunai" : paymentMethod;
  const orderDisabled = submitting || Boolean(createdOrderId) || total == null || tooFar || routeState !== "ok"
    || (paymentMethod === "Saldo" && walletBalance == null);
  const scheduledLabel = scheduledAt
    ? tt("tbk.scheduledChip", {
      when: scheduledAt.toLocaleString(lang === "en" ? "en-GB" : "id-ID", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
    })
    : "";

  const sheetAvail = Math.max(180, vh - footerH - sheetTop);
  // Tinggi sheet = isi nyata, dibatasi ruang tersedia; bila isi
  // lebih tinggi dari ruang, isi digulir di dalam sheet.
  const sheetH = contentH ? Math.min(sheetAvail, Math.max(180, contentH)) : sheetAvail;
  const compactClass = sheetAvail < 358 ? " tbk-sheet--xxcompact"
    : sheetAvail < 395 ? " tbk-sheet--xcompact" : sheetAvail < 445 ? " tbk-sheet--compact" : "";
  const distChip = route?.distanceKm != null
    ? `${route.distanceKm.toFixed(1).replace(".", ",")} km` : null;
  const saldoInsufficient = walletBalance != null && total != null && walletBalance < total;
  const paySub = displayMethod === "Saldo"
    ? (walletBalance != null ? tt("tbk.saldoHint", { balance: formatRupiah(walletBalance) }) : tt("tbk.saldoUnknown"))
    : displayMethod === "QRIS" ? tt("tbk.qrisFooterSub") : tt("tbk.cashFooterSub");

  const mapPickup = useMemo(
    () => (pickup ? { lat: pickup.lat, lon: pickup.lng, label: pickup.label } : null),
    [pickup?.lat, pickup?.lng, pickup?.label],
  );
  const mapDest = useMemo(
    () => (destination ? { lat: destination.lat, lon: destination.lng, label: destination.label } : null),
    [destination?.lat, destination?.lng, destination?.label],
  );
  const mapAccuracy = useMemo(
    () => (pickup?.mine && pickup.accuracy
      ? { lat: pickup.lat, lon: pickup.lng, radiusM: pickup.accuracy } : null),
    [pickup?.mine, pickup?.accuracy, pickup?.lat, pickup?.lng],
  );
  const mapFitPadding = useMemo(() => {
    const viewH = typeof window !== "undefined"
      ? (window.visualViewport?.height || window.innerHeight) : 800;
    const bottom = footerH + midVisibleH + 57;
    const top = Math.max(84, Math.min(sheetTop + 58, viewH - bottom - 60));
    return { top, bottom, left: 54, right: 62 };
  }, [footerH, midVisibleH, sheetTop]);
  // Kunci kamera = pasangan jemput-tujuan stabil, BUKAN jarak rute.
  const mapCameraKey = mapPickup && mapDest
    ? `${mapPickup.lat.toFixed(4)},${mapPickup.lon.toFixed(4)}>${mapDest.lat.toFixed(4)},${mapDest.lon.toFixed(4)}`
    : "none";

  return (
    <div className="tbk-service">
      <div className="tbk-map-full">
        <TomTomMap
          pickup={mapPickup}
          dest={mapDest}
          route={route?.geometry || null}
          height="100%" dark={dark} hideControls oneFingerPan preserveCamera pinStyle="preview"
          cameraKey={mapCameraKey}
          fitPadding={mapFitPadding}
          accuracyCircle={mapAccuracy}
          focusPoint={focusPoint}
          refitNonce={refitNonce || null}
        />
      </div>
      <div className="tbk-map-dim" ref={dimRef} aria-hidden="true" />

      <div className="tbk-topblock" ref={topRef}>
        <div className="tbk-addr-card">
          <div className="tbk-addr-rows">
            <button type="button" className="tbk-addr-row" onClick={onEditPickup}>
              <span className="tbk-addr-ic tbk-addr-ic--from"><Icon name="nav" size={12} /></span>
              <span className="tbk-addr-text">{pickup?.label || pickup?.address || tt("tbk.myLocation")}</span>
            </button>
            {stops.map((s, i) => (
              <div key={i} className="tbk-addr-row tbk-addr-row--stop">
                <span className="tbk-addr-ic tbk-addr-ic--stop" />
                <span className="tbk-addr-text">{s.label || s.address}</span>
                <button type="button" className="tbk-addr-remove" onClick={() => onRemoveStop(i)} aria-label={tt("tbk.close")}>
                  <Icon name="x" size={14} />
                </button>
              </div>
            ))}
            <button type="button" className="tbk-addr-row" onClick={onEditDest}>
              <span className="tbk-addr-ic tbk-addr-ic--to" />
              <span className="tbk-addr-text">{(destination?.label || destination?.address || "").split(",")[0]}</span>
            </button>
          </div>
          {stops.length < MAX_STOPS && (
            <button type="button" className="tbk-add-pill" onClick={onAddStop}>
              <span className="tbk-add-plus">+</span>{tt("tbk.addStop")}
            </button>
          )}
        </div>
        {tab === "car" && (
          <button type="button" className="tbk-split-banner" onClick={onSplit}>
            <Icon name="scissors" size={19} />
            <span>{tt("tbk.splitBanner")}</span>
            <Icon name="chevron" size={18} />
          </button>
        )}
      </div>

      <div
        className="tbk-map-chips" ref={chipsRef}
        style={{ bottom: footerH + midVisibleH + 13 }}
      >
        <button type="button" className="tbk-chip-back" onClick={onBack} aria-label={tt("tbk.back")}><Icon name="back" size={21} /></button>
        <button type="button" className="tbk-trip-chip" onClick={onTripType}>
          <Icon name="sparkle" size={16} /> {tt("tbk.changeTrip")}
        </button>
        <button type="button" className="tbk-chip-back tbk-target-chip" onClick={onTarget} aria-label={tt("tbk.target")}>
          <Icon name="target" size={22} />
        </button>
      </div>

      <section
        className={`tbk-services-sheet${compactClass}`} ref={sheetRef}
        style={{ bottom: footerH, height: sheetH }} aria-label={tab === "bike" ? "T-Bike" : "T-Car"}
      >
        <div
          className="tbk-drag-zone" ref={dragRef} role="button" tabIndex={0}
          aria-label={tt("tbk.changeTrip")} onClick={toggleSheet}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSheet(); } }}
        >
          <div className="tbk-handle" />
        </div>
        <div className="tbk-tabs" ref={tabsRef} role="tablist">
          <button type="button" role="tab" aria-selected={tab === "bike"}
            className={tab === "bike" ? "on" : ""} onClick={() => onSwitchTab("bike")}>
            {tt("tbk.tabBike")}
          </button>
          <button type="button" role="tab" aria-selected={tab === "car"}
            className={tab === "car" ? "on" : ""} onClick={() => onSwitchTab("car")}>
            {tt("tbk.tabCar")}
          </button>
        </div>

        <div className="tbk-sheet-scroll" ref={scrollRef}>
          {routeState === "error" && (
            <div className="tbk-route-error">
              <p>{tt("tbk.routeFailed")}</p>
              <button type="button" onClick={onRetry}>{tt("tbk.retry")}</button>
            </div>
          )}
          {tooFar && <div className="tbk-route-error"><p>{tt("tbk.tooFar")}</p></div>}

          {tabSkeleton ? (
            <div className="tbk-skeleton" aria-hidden="true">
              <div className="tbk-skel-card">
                <span className="tbk-skel-bar w40" /><span className="tbk-skel-bar w85" /><span className="tbk-skel-bar w65" />
              </div>
              <div className="tbk-skel-card">
                <span className="tbk-skel-bar w40" /><span className="tbk-skel-bar w65" />
              </div>
            </div>
          ) : (
            <>
              <div className={`tbk-svc-card${selectedService !== second.id ? " selected" : ""}`} ref={card1Ref}>
                <button type="button" className="tbk-svc-head" onClick={() => onSelectService(cepat.id)}>
                  <span className="tbk-svc-veh">
                    <VehicleArt kind={tab === "bike" ? "bike" : "car"} body="#1B9BFF" dark="#274BA7" />
                  </span>
                  <span>
                    <b>{tab === "bike" ? tt("tbk.bikeName") : tt("tbk.carName")} <i className="tbk-info-ic">i</i></b>
                    <span className="tbk-svc-pax">
                      <Icon name="person" size={14} />
                      {tt("tbk.passengers", { n: tab === "bike" ? 1 : 4 })}
                    </span>
                  </span>
                </button>
                {[{ svc: cepat, label: tt("tbk.cepat"), tag: "cepat", desc: tt(tab === "bike" ? "tbk.cepatDescBike" : "tbk.cepatDescCar") },
                  { svc: hemat, label: tt("tbk.hemat"), tag: "hemat", desc: tt(tab === "bike" ? "tbk.hematDescBike" : "tbk.hematDescCar") }].map(({ svc, label, tag, desc }) => (
                  <button
                    key={svc.id} type="button" role="radio"
                    className="tbk-tier-row"
                    onClick={() => onSelectService(svc.id)}
                    aria-checked={selectedService === svc.id}
                  >
                    <span className="tbk-tier-grow">
                      <span className="tbk-tier-top">
                        <span className={`tbk-tag tbk-tag--${tag}`}>{label}</span>
                        {distChip && <span className="tbk-min-chip">{distChip}</span>}
                      </span>
                      <span className="tbk-tier-desc">{desc}</span>
                    </span>
                    {priceRow(svc)}
                    <span className="tbk-radio" aria-hidden="true" />
                  </button>
                ))}
              </div>

              <div className={`tbk-svc-card${selectedService === second.id ? " selected" : ""}`} ref={card2Ref}>
                <button
                  type="button" className="tbk-svc-head tbk-svc-head--second"
                  onClick={() => onSelectService(second.id)} aria-pressed={selectedService === second.id}
                >
                  <span className="tbk-svc-veh">
                    {tab === "bike"
                      ? <VehicleArt kind="bike" body="#3A465C" dark="#22304A" />
                      : <VehicleArt kind="car" body="#274BA7" xl />}
                  </span>
                  <span className="tbk-tier-grow">
                    <b>{tab === "bike" ? tt("tbk.comfort") : tt("tbk.xl")}</b>
                    <span className="tbk-svc-meta">
                      {distChip && <span className="tbk-min-chip">{distChip}</span>}
                      <span className="tbk-svc-pax">
                        <Icon name="person" size={14} />
                        {tt("tbk.passengers", { n: tab === "bike" ? 1 : 6 })}
                      </span>
                    </span>
                    <span className="tbk-svc-desc">{tab === "bike" ? tt("tbk.comfortDesc") : tt("tbk.xlDesc")}</span>
                  </span>
                  {priceRow(second)}
                </button>
              </div>
            </>
          )}
        </div>
        <p className="tbk-tariff-note" ref={tariffRef}>
          <Icon name="doc" size={17} /> {tt("tbk.tariffNote")}
        </p>
      </section>

      <footer className="tbk-footer" ref={footerRef}>
        {submitError && (
          <div className="tbk-submit-error" role="alert">
            <span>{submitError}</span>
            {createdOrderId && (
              <button type="button" onClick={onViewActivity}>{tt("tbk.viewActivity")}</button>
            )}
          </div>
        )}
        <div className="tbk-footer-row">
          <button type="button" className="tbk-pay-cell" onClick={onPayment}>
            <span className="tbk-pay-ic"><Icon name="nav" size={14} /></span>
            <span className="tbk-pay-txt">
              <b>
                {displayMethod === "Saldo" ? tt("tbk.paySaldo") : displayMethod === "QRIS" ? tt("tbk.payQris") : tt("tbk.payTunai")}
                <Icon name="chevron" size={14} />
              </b>
              <span className={`tbk-pay-sub${displayMethod === "Saldo" && saldoInsufficient ? " red" : ""}`}>{paySub}</span>
            </span>
          </button>
          <button type="button" className="tbk-voucher-pill" onClick={onVoucher}>
            <Icon name="ticket" size={16} />
            <span>{voucherPillLabel}</span>
          </button>
          <button type="button" className="tbk-grid-btn" onClick={onMore} aria-label={tt("tbk.moreOptions")}>
            <Icon name="grid" size={19} />
          </button>
        </div>
        {scheduledAt && (
          <div className="tbk-sched-marker">
            <button type="button" className="tbk-sched-marker-main" onClick={onSchedule}>
              <Icon name="calendar" size={17} />
              <span>{scheduledLabel}</span>
            </button>
            <button type="button" className="tbk-sched-clear" onClick={onRemoveSchedule} aria-label={tt("tbk.removeSchedule")}>
              <Icon name="x" size={15} />
            </button>
          </div>
        )}
        <div className="tbk-order-row">
          {tab === "car" && (
            <button
              type="button" className={`tbk-calendar-btn${scheduledAt ? " on" : ""}`}
              onClick={onSchedule} aria-label={tt("tbk.scheduleTitle")}
            >
              <Icon name="calendarClock" size={26} />
            </button>
          )}
          <button type="button" className="tbk-order-btn" disabled={orderDisabled} onClick={onSubmit}>
            <span className="tbk-order-lbl">{tt("tbk.order")}</span>
            <span className="tbk-order-total">
              {discount > 0 && total != null && <s>{formatRupiah(total + discount)}</s>}
              {total != null ? formatRupiah(total) : "—"}
            </span>
            <span className="tbk-order-arr"><Icon name="arrowRight" size={18} /></span>
          </button>
        </div>
      </footer>
    </div>
  );
}

// ---------- Halaman Voucher layar penuh ----------
function VoucherPage({ tt, lang, tab, selectedService, entries, promoId, checking, onBack, onUse, onRemove }) {
  const picked = entries.find((e) => e.promo.id === promoId) || null;
  const available = entries.filter((e) => e.eligible && e.promo.id !== promoId);
  const other = entries.filter((e) => !e.eligible && !e.applies && e.promo.id !== promoId);
  const unavailable = entries.filter((e) => !e.eligible && e.applies && e.promo.id !== promoId);
  const serviceLabel = {
    motor: "t-bike CEPAT", motor_hemat: "t-bike HEMAT", bike_comfort: "t-bike Comfort",
    hemat: "t-car CEPAT", car_hemat: "t-car HEMAT", xl: "t-car XL",
  }[selectedService] || (tab === "bike" ? "t-bike CEPAT" : "t-car CEPAT");

  const Card = ({ entry, isPicked = false }) => {
    const { promo, eligible, reason } = entry;
    const forTxt = promo.badge
      ? tt("tbk.voucherForNew")
      : tt("tbk.voucherFor", { service: lang === "en" ? promo.serviceLabel_en || promo.serviceLabel : promo.serviceLabel });
    const terms = promo.id === "diskon-5000"
      ? tt("tbk.voucherTerms1", { min: formatRupiah(promo.minOrder) })
      : tt("tbk.voucherTerms2", { min: formatRupiah(promo.minOrder) });
    const chip = promo.badge
      ? (lang === "en" ? promo.badge_en || promo.badge : promo.badge).toLowerCase()
      : promo.services.map((x) => x.toLowerCase()).join(" · ");
    return (
      <div className="tbk-vcard">
        <div className="tbk-vcard-top">
          <span className="tbk-vcard-disc">
            <b>{lang === "en" ? promo.title_en || promo.title : promo.title}</b>
            <span className="tbk-vcard-for">{forTxt}</span>
            <span className="tbk-vcard-terms">{terms}</span>
            {!eligible && reason ? <span className="tbk-vcard-reason">{reason}</span> : null}
          </span>
          {!isPicked && (
            <button type="button" className="tbk-pakai-btn" onClick={() => onUse(promo)}>
              {tt("tbk.voucherUse")}
            </button>
          )}
        </div>
        <div className="tbk-vcard-tear">
          {isPicked ? (
            <>
              <span className="tbk-svc-chip tbk-svc-chip--picked">{serviceLabel} | {tt("tbk.selected")}</span>
              <button type="button" className="tbk-lepas-btn" onClick={onRemove}>{tt("tbk.voucherRemove")}</button>
            </>
          ) : (
            <span className="tbk-svc-chip">{chip}</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="tbk-voucher-page">
      <header className="tbk-voucher-head">
        <div className="tbk-voucher-head-row">
          <button type="button" className="tbk-voucher-x" onClick={onBack} aria-label={tt("tbk.close")}>
            <Icon name="x" size={19} />
          </button>
          <h2>{tt("tbk.voucherTitle")}</h2>
        </div>
        <label className="tbk-promo-pill">
          <input disabled placeholder={tt("tbk.promoCode")} aria-label={tt("tbk.promoCode")} />
          <span className="tbk-promo-go"><Icon name="chevron" size={17} /></span>
        </label>
      </header>
      <div className="tbk-voucher-scroll">
        {checking && <p className="tbk-vouch-note">{tt("tbk.voucherChecking")}</p>}
        {picked && (
          <><p className="tbk-vouch-sec">{tt("tbk.voucherPickedSec")}</p><Card entry={picked} isPicked /></>
        )}
        {available.length > 0 && (
          <><p className="tbk-vouch-sec">{tt("tbk.voucherAvailable")}</p>
            {available.map((e) => <Card key={e.promo.id} entry={e} />)}</>
        )}
        <p className="tbk-vouch-sec">{tt("tbk.voucherOther")}</p>
        {other.length > 0
          ? other.map((e) => <Card key={e.promo.id} entry={e} />)
          : <p className="tbk-vouch-empty">{tt("tbk.voucherOtherNote")}</p>}
        <p className="tbk-vouch-sec">{tt("tbk.voucherUnavailableSec")}</p>
        <p className="tbk-vouch-note">{tt("tbk.voucherUnavailableNote")}</p>
        {unavailable.length > 0
          ? unavailable.map((e) => <Card key={e.promo.id} entry={e} />)
          : <p className="tbk-vouch-empty">{tt("tbk.voucherEmptyUnavailable")}</p>}
      </div>
    </div>
  );
}

// ---------- Sheet metode pembayaran ----------
// ---------- Sheet Pilih tipe perjalanan (chip Ganti tipe trip) ----------
// Pola foto referensi Andrea 12 Des 18:05 WIB, biru Tinulung.
// Personal tipe aktif sungguhan; Bisnis/Akun Keluarga belum ada
// infrastrukturnya -> Aktifkan membuka keterangan jujur di sheet.
function TripTypeSheet({ tt, onClose }) {
  const [expanded, setExpanded] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const sheetRef = useRef(null);
  const dragRef = useRef(null);

  function onTouchStart(e) {
    dragRef.current = { y: e.touches[0].clientY, dy: 0 };
  }
  function onTouchMove(e) {
    const g = dragRef.current;
    if (!g) return;
    g.dy = Math.max(0, e.touches[0].clientY - g.y);
    const el = sheetRef.current;
    if (el) {
      el.style.animation = "none";
      el.style.transition = "none";
      el.style.transform = `translate3d(0, ${g.dy}px, 0)`;
    }
  }
  function onTouchEnd() {
    const g = dragRef.current;
    dragRef.current = null;
    if (!g) return;
    if (g.dy > 90) { onClose(); return; }
    const el = sheetRef.current;
    if (el) {
      el.style.transition = "transform .22s cubic-bezier(.22,1,.36,1)";
      el.style.transform = "translate3d(0, 0, 0)";
    }
  }

  return (
    <div className="tbk-scrim" onClick={onClose}>
      <div
        className="tbk-sheet tbk-tt-sheet" ref={sheetRef}
        role="dialog" aria-modal="true" aria-label={tt("tbk.tripTypeTitle")}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="tbk-tt-drag"
          onTouchStart={onTouchStart} onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}
        >
          <div className="tbk-grab"><div className="tbk-handle" /></div>
          <h2 className="tbk-tt-title">{tt("tbk.tripTypeTitle")}</h2>
        </div>
        <div className="tbk-tt-body">
          <div className="tbk-tt-card">
            <button
              type="button" className="tbk-tt-card-head"
              aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}
            >
              <b>{tt("tbk.myTrips")}</b>
              <span className={`tbk-tt-chev${expanded ? "" : " down"}`}>
                <Icon name="chevronUp" size={20} />
              </span>
            </button>
            {expanded && (
              <>
                <div className="tbk-tt-row" role="radio" aria-checked="true">
                  <span className="tbk-tt-ic"><Icon name="person" size={22} /></span>
                  <span className="tbk-tt-row-txt">{tt("tbk.personalMain")}</span>
                  <span className="tbk-radio tbk-tt-radio-on" aria-hidden="true" />
                </div>
                <div className="tbk-tt-row">
                  <span className="tbk-tt-ic"><Icon name="briefcase" size={22} /></span>
                  <span className="tbk-tt-row-txt">{tt("tbk.business")}</span>
                  <button type="button" className="tbk-tt-activate" onClick={() => setUnavailable(true)}>
                    {tt("tbk.activate")}
                  </button>
                </div>
              </>
            )}
          </div>
          <div className="tbk-tt-card">
            <div className="tbk-tt-family-head">
              <span className="tbk-tt-ic"><Icon name="people" size={24} /></span>
              <b>{tt("tbk.familyAccount")}</b>
              <span className="tbk-tt-new">{tt("tbk.newBadge")}</span>
            </div>
            <div className="tbk-tt-family-row">
              <p>{tt("tbk.familyDesc")}</p>
              <button type="button" className="tbk-tt-activate" onClick={() => setUnavailable(true)}>
                {tt("tbk.activate")}
              </button>
            </div>
          </div>
          {unavailable && (
            <p className="tbk-tt-unavailable" role="status">{tt("tbk.tripTypeUnavailable")}</p>
          )}
        </div>
        <div className="tbk-tt-actions">
          <button type="button" className="tbk-tt-btn tbk-tt-btn--ghost" onClick={onClose}>
            {tt("tbk.cancelShort")}
          </button>
          <button type="button" className="tbk-tt-btn" onClick={onClose}>
            {tt("tbk.saveContinue")}
          </button>
        </div>
      </div>
    </div>
  );
}

function PaymentSheet({ tt, paymentMethod, primaryPayment, walletBalance, pointsBalance, saldoInsufficient, onClose, onSelect, onMakePrimary, onTopUp }) {
  const [revealed, setRevealed] = useState(null);
  const touchRef = useRef(null);

  const rows = [
    {
      id: "Saldo", icon: "wallet", label: tt("tbk.paySaldo"),
      hint: walletBalance != null ? tt("tbk.saldoHint", { balance: formatRupiah(walletBalance) })
        : tt("tbk.saldoUnknown"),
      hintRed: saldoInsufficient,
      disabled: saldoInsufficient, action: onTopUp, actionLabel: tt("tbk.topUp"),
    },
    {
      id: "QRIS", icon: "qr", label: tt("tbk.payQris"),
      hint: tt("tbk.qrisHint"), disabled: true,
    },
    {
      id: "Tunai", icon: "cash", label: tt("tbk.payTunai"),
      hint: tt("tbk.cashHint"), disabled: false,
    },
  ];

  function rowTouchStart(id, e) {
    touchRef.current = { id, x: e.touches[0].clientX };
  }
  function rowTouchEnd(id, e) {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start || start.id !== id) return;
    const dx = e.changedTouches[0].clientX - start.x;
    if (dx < -50) setRevealed(id);
    else if (dx > 30) setRevealed(null);
  }

  return (
    <div className="tbk-scrim" onClick={onClose}>
      <div className="tbk-sheet tbk-pay-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="tbk-grab"><div className="tbk-handle" /></div>
        <h2>{tt("tbk.payTitle")}</h2>
        <div className="tbk-pay-scroll">
          {pointsBalance != null && (
            <div className="tbk-poin-row">
              <span className="tbk-coin" aria-hidden="true">P</span>
              <span className="tbk-poin-txt">
                <b>{tt("tbk.pointsTitle")}</b>
                <span>{tt("tbk.pointsSub", { points: pointsBalance.toLocaleString("id-ID") })} <span className="tbk-poin-check">✓</span></span>
              </span>
              <button
                type="button" className="tbk-switch" role="switch" aria-checked="true"
                aria-label={tt("tbk.pointsAuto")} disabled
              />
            </div>
          )}
          <div className="tbk-pay-sec">
            <h4>{tt("tbk.payMethodSec")}</h4>
            <p>{tt("tbk.paySwipeHint")}</p>
          </div>
          <div className="tbk-pay-list">
            {rows.map((row) => (
              <div key={row.id} className="tbk-pay-swipe">
                {revealed === row.id && !row.disabled && (
                  <button
                    type="button"
                    className={`tbk-pay-primary-action${primaryPayment === row.id ? " done" : ""}`}
                    disabled={primaryPayment === row.id}
                    onClick={() => onMakePrimary(row.id)}
                  >
                    {primaryPayment === row.id ? tt("tbk.alreadyPrimary") : tt("tbk.makePrimary")}
                  </button>
                )}
                <div
                  className={`tbk-pay-row${row.disabled ? " off" : ""}${revealed === row.id ? " revealed" : ""}`}
                  onTouchStart={(e) => rowTouchStart(row.id, e)}
                  onTouchEnd={(e) => rowTouchEnd(row.id, e)}
                >
                  <button
                    type="button" className="tbk-pay-main" disabled={row.disabled}
                    aria-checked={paymentMethod === row.id} role="radio"
                    onClick={() => { if (revealed === row.id) setRevealed(null); else onSelect(row.id); }}
                  >
                    <span className="tbk-pay-icon"><Icon name={row.icon} size={22} /></span>
                    <span className="tbk-pay-body">
                      <strong>
                        {row.label}
                        {primaryPayment === row.id && <span className="tbk-primary-badge">{tt("tbk.primary")}</span>}
                      </strong>
                      <small className={row.hintRed ? "red" : ""}>{row.hint}</small>
                    </span>
                  </button>
                  {row.action && (
                    <button type="button" className="tbk-topup-btn" onClick={row.action}>{row.actionLabel}</button>
                  )}
                  <button
                    type="button" className="tbk-radio-btn" disabled={row.disabled}
                    aria-label={row.label} aria-checked={paymentMethod === row.id} role="radio"
                    onClick={() => { if (revealed === row.id) setRevealed(null); else onSelect(row.id); }}
                  >
                    <span className="tbk-radio" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="tbk-pay-sec">
            <h4>{tt("tbk.addMethodSec")}</h4>
          </div>
          <div className="tbk-add-method" aria-disabled="true">
            <span className="tbk-pay-icon tbk-pay-icon--add"><Icon name="plus" size={20} /></span>
            <span className="tbk-pay-body">
              <strong>{tt("tbk.addMethod")}</strong>
              <small>{tt("tbk.addMethodHint")}</small>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Sheet jadwal (ikon kalender T-Car) ----------
function ScheduleSheetTbk({ tt, lang, initial, paymentMethod, onClose, onSet, onRemove }) {
  const now = useMemo(() => new Date(), []);
  const startDefault = useMemo(() => {
    const d = new Date(now.getTime() + 60 * 60 * 1000);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    return d;
  }, [now]);
  const base = initial || startDefault;
  const [dayOffset, setDayOffset] = useState(() => {
    const a = new Date(base); a.setHours(0, 0, 0, 0);
    const b = new Date(now); b.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((a - b) / 86400000));
  });
  const [pickOpen, setPickOpen] = useState(false);
  const [minutes, setMinutes] = useState(base.getHours() * 60 + base.getMinutes());
  const timeRef = useRef(null);
  const ampmRef = useRef(null);
  const ITEM_H = 44;

  const slots = useMemo(() => Array.from({ length: 288 }, (_, i) => i * 5), []);
  const fmtSlot = (m) => {
    const f = (x) => {
      const h24 = Math.floor(x / 60) % 24;
      const h = h24 % 12 === 0 ? 12 : h24 % 12;
      return `${String(h).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
    };
    return `${f(m)}-${f(m + 5)}`;
  };
  const ampm = minutes >= 720 ? "PM" : "AM";

  useEffect(() => {
    if (timeRef.current) timeRef.current.scrollTop = Math.floor(minutes / 5) * ITEM_H;
    if (ampmRef.current) ampmRef.current.scrollTop = (ampm === "PM" ? 1 : 0) * ITEM_H;
    // Hanya posisi awal roda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onTimeScroll() {
    const el = timeRef.current;
    if (!el) return;
    const idx = Math.min(287, Math.max(0, Math.round(el.scrollTop / ITEM_H)));
    // Roda waktu 24 jam dalam rentang 5 menit: indeks 0..287.
    setMinutes(idx * 5);
  }
  function onAmpmScroll() {
    const el = ampmRef.current;
    if (!el) return;
    const idx = Math.min(1, Math.max(0, Math.round(el.scrollTop / ITEM_H)));
    setMinutes((prev) => {
      const within = prev % 720;
      return idx === 1 ? within + 720 : within;
    });
    if (timeRef.current) {
      const within = minutes % 720;
      timeRef.current.scrollTop = Math.floor(((idx === 1 ? within + 720 : within)) / 5) * ITEM_H;
    }
  }

  const chosen = useMemo(() => {
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    return d;
  }, [now, dayOffset, minutes]);
  const valid = chosen.getTime() > now.getTime() + 5 * 60 * 1000;
  const dayLabel = dayOffset === 0 ? tt("tbk.today") : dayOffset === 1 ? tt("tbk.tomorrow")
    : chosen.toLocaleDateString(lang === "en" ? "en-GB" : "id-ID", { weekday: "short", day: "numeric", month: "short" });

  // Grid tanggal pratinjau: 7 hari mulai lusa (offset 2..8).
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() + i + 2);
    const loc = lang === "en" ? "en-GB" : "id-ID";
    return {
      offset: i + 2,
      day: d.toLocaleDateString(loc, { weekday: "short" }).replace(".", ""),
      date: d.getDate(),
      mon: d.toLocaleDateString(loc, { month: "short" }).replace(".", ""),
      label: d.toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short" }),
    };
  });

  return (
    <div className="tbk-scrim" onClick={onClose}>
      <div className="tbk-schedule-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="tbk-schedule-bar">{tt("tbk.scheduleBar")}</div>
        <div className="tbk-schedule-body">
          <h2>{tt("tbk.scheduleTitle")}</h2>
          <div className="tbk-schedule-chips">
            <button type="button" className={dayOffset === 0 && !pickOpen ? "on" : ""}
              onClick={() => { setDayOffset(0); setPickOpen(false); }}>{tt("tbk.today")}</button>
            <button type="button" className={dayOffset === 1 && !pickOpen ? "on" : ""}
              onClick={() => { setDayOffset(1); setPickOpen(false); }}>{tt("tbk.tomorrow")}</button>
            <button type="button" className={pickOpen || dayOffset > 1 ? "on" : ""}
              onClick={() => setPickOpen((v) => !v)}>
              <Icon name="calendar" size={17} /> {tt("tbk.pickDate")}
            </button>
          </div>
          {pickOpen && (
            <div className="tbk-schedule-dates">
              {dates.map((d) => (
                <button key={d.offset} type="button" className={`tbk-schedule-date${dayOffset === d.offset ? " on" : ""}`}
                  aria-label={d.label} onClick={() => setDayOffset(d.offset)}>
                  <span>{d.day}</span><b>{d.date}</b><small>{d.mon}</small>
                </button>
              ))}
            </div>
          )}
          <div className="tbk-schedule-estimate">
            <small>{tt("tbk.pickupEstimate")}</small>
            <strong>{dayLabel} <span>|</span> {fmtSlot(minutes)} <span>|</span> {ampm}</strong>
          </div>
          <div className="tbk-wheel-wrap">
            <div className="tbk-wheel" ref={timeRef} onScroll={onTimeScroll} aria-label={tt("tbk.pickupEstimate")}>
              <div className="tbk-wheel-pad" />
              {slots.map((m) => (
                <div key={m} className={`tbk-wheel-item${m === minutes ? " on" : ""}`}>{fmtSlot(m)}</div>
              ))}
              <div className="tbk-wheel-pad" />
            </div>
            <div className="tbk-wheel tbk-wheel--ampm" ref={ampmRef} onScroll={onAmpmScroll} aria-label="AM/PM">
              <div className="tbk-wheel-pad" />
              {["AM", "PM"].map((v) => (
                <div key={v} className={`tbk-wheel-item${v === ampm ? " on" : ""}`}>{v}</div>
              ))}
              <div className="tbk-wheel-pad" />
            </div>
            <div className="tbk-wheel-lines" aria-hidden="true" />
          </div>
          {paymentMethod === "Saldo" && <p className="tbk-schedule-note">{tt("tbk.scheduleSaldoNote")}</p>}
          <div className="tbk-schedule-actions">
            <button type="button" className="tbk-sched-cancel" onClick={onClose}>{tt("tbk.cancel")}</button>
            <button type="button" className="tbk-sched-set" disabled={!valid} onClick={() => valid && onSet(chosen)}>
              {tt("tbk.setSchedule")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
