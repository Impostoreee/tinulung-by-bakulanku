"use client";

// T-Bike/T-Car customer layar penuh, rebuild monokrom
// (Andrea 18 Des 2026, patokan pratinjau-rebuild-tinulung-customer):
// Mau pergi (header polos, tanpa hero ilustrasi) -> Set lokasi
// jemput (pin tengah, peta bergerak di bawahnya) -> peta rute abu
// + kartu alamat 62px + sheet layanan tiga posisi, tab
// T-Bike|T-Car swipe, Cepat/Hemat (Hemat 90% Cepat, server),
// kartu kedua Comfort/XL, rincian tarif + jasa Rp2.000, sheet
// pembayaran, halaman Voucher, sheet jadwal kalender T-Car.
// Estimasi dari data asli: durasi rute TomTom
// (routeVia -> minutes dari travelTimeInSeconds) -> jam sampai
// = berangkat + durasi. Menit jemput TIDAK ditampilkan sebelum
// driver ditugaskan (belum ada data dispatch untuk customer),
// jadi tidak ada angka karangan. Data asli: GPS, TomTom,
// fare-quote server, voucher server, saldo/poin asli, order
// sungguhan pola QuickOrder. Split bill belum ada servernya ->
// sheet jujur. QRIS trip nonaktif jujur.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";
import { getAccount, getSession, syncSessionFromServer } from "../lib/dashboard";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import {
  locatePrecise, readPrecisePickup, refinePickupEstimate, routeVia, savePrecisePickup,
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
// Target akurasi GPS jemput T-Bike/T-Car maksimal 4 m
// (Diioskyy 1 Jan 2027); fallback jujur fix terbaik sesudah 30 dtk.
const PICKUP_TARGET_ACCURACY_M = 4;
const MAX_STOPS = 5;

// Jam HH.MM dari waktu acuan + durasi rute asli (menit).
function arrivalClock(baseDate, durationMin) {
  if (!baseDate || durationMin == null || !Number.isFinite(Number(durationMin))) return null;
  const d = new Date(baseDate.getTime() + Number(durationMin) * 60000);
  return `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
}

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
    estimated: Boolean(p.estimated),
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

// Ikon kendaraan garis monokrom pratinjau rebuild (chip abu di
// CSS .tbk-svc-veh); warna mengikuti currentColor tema.
function VehicleArt({ kind }) {
  return <Icon name={kind === "car" ? "car" : "bike"} size={27} />;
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
  const [screen, setScreenRaw] = useState("home"); // home|search|setpickup|service|searching
  // Arah transisi layar (batch 3): maju geser dari kanan, mundur
  // (Back/kembali ke layar berurutan lebih awal) dari kiri.
  const [navBack, setNavBack] = useState(false);
  const screenRef = useRef("home");
  const setScreen = useCallback((next) => {
    const rank = { home: 0, search: 1, setpickup: 1, service: 2, searching: 3 };
    setNavBack((rank[next] ?? 0) < (rank[screenRef.current] ?? 0));
    screenRef.current = next;
    setScreenRaw(next);
  }, []);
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
  // QRIS trip belum tersedia: preferensi lama "QRIS" tidak boleh
  // menjadi metode terpilih (footer/order akan menjanjikan QRIS).
  const initialPay = () => {
    const v = loadPrimaryPayment();
    return v === "QRIS" ? "Tunai" : v;
  };
  const [paymentMethod, setPaymentMethod] = useState(initialPay);
  const [primaryPayment, setPrimaryPayment] = useState(initialPay);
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
  const [pickupManual, setPickupManual] = useState(false);
  const [refineNonce, setRefineNonce] = useState(0);
  const pickupManualRef = useRef(false);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [createdOrderId, setCreatedOrderId] = useState(null);
  const [searching, setSearching] = useState(null); // {orderId, dispatchFailed}
  const [tabSkeleton, setTabSkeleton] = useState(false);
  const [offline, setOffline] = useState(false);
  const draftRestoredRef = useRef(false);
  const navInitRef = useRef(false);
  const navPopRef = useRef(false);
  const retryDispatchLock = useRef(false);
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
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (sheet) setSheet(null);
      else if (voucherOpen) setVoucherOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, voucherOpen]);

  // Koneksi putus: banner jujur, pulih sendiri saat online lagi.
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => { window.removeEventListener("online", sync); window.removeEventListener("offline", sync); };
  }, []);

  // Focus-trap sheet/halaman voucher: Tab berputar di dalam,
  // fokus awal masuk dialog, fokus kembali ke pembuka saat tutup.
  useEffect(() => {
    if (!sheet && !voucherOpen) return undefined;
    const opener = document.activeElement;
    const dialog = document.querySelector('.tbk-app [role="dialog"], .tbk-app .tbk-voucher-page');
    if (!dialog) return undefined;
    const focusables = () => [...dialog.querySelectorAll(
      'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
    )].filter((el) => el.offsetParent !== null);
    const first = focusables()[0];
    if (first) first.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== "Tab") return;
      const els = focusables();
      if (!els.length) return;
      const firstEl = els[0];
      const lastEl = els[els.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
      else if (!dialog.contains(document.activeElement)) { e.preventDefault(); firstEl.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (opener && document.contains(opener)) opener.focus?.({ preventScroll: true });
    };
  }, [sheet, voucherOpen]);

  // Tombol Back browser/HP: tutup sheet/voucher dulu, lalu mundur
  // layar internal satu langkah; titik jemput/tujuan tidak hilang.
  // Entri riwayat internal ditandai state.tbkScreen; navigasi
  // Next.js di luar komponen ini tidak disentuh.
  useEffect(() => {
    if (!navInitRef.current) {
      navInitRef.current = true;
      try { window.history.replaceState({ ...(window.history.state || {}), tbkScreen: screen }, ""); } catch { /* abaikan */ }
      return;
    }
    if (navPopRef.current) { navPopRef.current = false; return; }
    try { window.history.pushState({ tbkScreen: screen, tbkSheet: sheet, tbkVoucher: voucherOpen }, ""); } catch { /* abaikan */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, sheet, voucherOpen]);
  useEffect(() => {
    const onPop = (e) => {
      const st = e.state;
      if (!st || !("tbkScreen" in st)) return;
      navPopRef.current = true;
      if (sheet || voucherOpen) { setSheet(null); setVoucherOpen(false); return; }
      const target = st.tbkScreen;
      if (target && target !== screen && target !== "searching") setScreen(target);
      else if (screen === "searching") {
        // Sedang mencari driver: Back tidak membatalkan/meninggalkan
        // order diam-diam; tetap di layar ini.
        try { window.history.pushState({ tbkScreen: "searching" }, ""); } catch { /* abaikan */ }
        navPopRef.current = false;
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [screen, sheet, voucherOpen]);

  // Draft alur (tujuan, singgahan, layanan, pembayaran, promo,
  // jadwal) disimpan lokal sesi ini: refresh di tengah alur tidak
  // menghilangkan pilihan. Kedaluwarsa 2 jam, dibersihkan sesudah
  // order tercipta. Titik jemput GPS tetap dari GPS segar.
  useEffect(() => {
    if (draftRestoredRef.current) return;
    draftRestoredRef.current = true;
    try {
      const raw = sessionStorage.getItem("tbk-draft");
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || Date.now() - d.at > 2 * 60 * 60 * 1000) { sessionStorage.removeItem("tbk-draft"); return; }
      if (d.destination?.lat != null) setDestination(d.destination);
      if (Array.isArray(d.stops)) setStops(d.stops.slice(0, MAX_STOPS));
      if (d.selectedService && findTbkService(d.selectedService)) {
        setSelectedService(d.selectedService);
        setTab(findTbkService(d.selectedService).tab);
      }
      if (d.paymentMethod && d.paymentMethod !== "QRIS") setPaymentMethod(d.paymentMethod);
      if (d.promoId) setPromoId(d.promoId);
      if (d.scheduledAt) setScheduledAt(new Date(d.scheduledAt));
      if (d.destination?.lat != null) setScreen("service");
    } catch { /* draft rusak diabaikan */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!draftRestoredRef.current) return;
    try {
      if (createdOrderId) { sessionStorage.removeItem("tbk-draft"); return; }
      if (!destination) return;
      sessionStorage.setItem("tbk-draft", JSON.stringify({
        at: Date.now(), destination, stops, selectedService,
        paymentMethod, promoId, scheduledAt: scheduledAt ? scheduledAt.toISOString() : null,
      }));
    } catch { /* penyimpanan penuh/ditolak: alur tetap jalan */ }
  }, [destination, stops, selectedService, paymentMethod, promoId, scheduledAt, createdOrderId]);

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
        displayLat: precise.lat, displayLng: precise.lon,
        snappedToRoad: Boolean(precise.snappedToRoad),
        accuracy: Number.isFinite(Number(precise.accuracy)) ? Number(precise.accuracy) : null,
      });
    }
    // Cache hanya tampilan awal: selalu verifikasi GPS segar di
    // latar belakang dan ganti titik jemput bila fix baru lebih
    // presisi atau perangkat sudah berpindah. Jemput manual
    // (mine !== true) tidak pernah ditimpa.
    let cancelled = false;
    // Cache hanya final bila akurasinya <=4 m; cache lebih kasar
    // hanya tampilan awal dan tetap diverifikasi GPS segar.
    if (!precise || !(Number(precise.accuracy) <= PICKUP_TARGET_ACCURACY_M)) setPickupLocating(true);
    // Fix terbaik membaik -> geser titik jemput live (label nama
    // jalan menyusul hasil akhir). Jemput manual tidak ditimpa.
    const onFix = (fix) => {
      if (cancelled) return;
      const cur = pickupRef.current;
      if (cur && !cur.mine) return;
      setPickup({
        address: cur?.address || t("tbk.myLocation"),
        label: cur?.label || t("tbk.myLocation"),
        lat: fix.lat, lng: fix.lon, mine: true, accuracy: fix.accuracy, estimated: Boolean(fix.estimated),
        displayLat: fix.displayLat ?? fix.lat, displayLng: fix.displayLon ?? fix.lon,
        snappedToRoad: Boolean(fix.snappedToRoad),
      });
    };
    locatePrecise(t("tbk.myLocation"), onFix, { targetAccuracyM: PICKUP_TARGET_ACCURACY_M, maxWaitMs: 30000 }).then((res) => {
      if (cancelled) return;
      setPickupLocating(false);
      if (!res?.place) return;
      const cur = pickupRef.current;
      if (cur && !cur.mine) return;
      savePrecisePickup({ ...res.place, snappedToRoad: Boolean(res.snappedToRoad) }, res.accuracy);
      setPickup({
        address: res.place.label || "", label: res.place.short || res.place.label || "",
        lat: res.place.lat, lng: res.place.lon, mine: true, accuracy: res.accuracy, estimated: Boolean(res.estimated),
        displayLat: res.displayLat ?? res.place.lat, displayLng: res.displayLon ?? res.place.lon,
        snappedToRoad: Boolean(res.snappedToRoad),
      });
    }).catch(() => { if (!cancelled) setPickupLocating(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Penyempurnaan berlanjut selama layar Set lokasi jemput
  // terbuka dan titik belum manual (Diioskyy 1 Jan 2027: hasil
  // awal ±6 m belum cukup): GPS segar digabung estimator sampai
  // <=4 m atau 60 detik tambahan (total pencarian ~90 detik),
  // lalu berhenti sendiri. Titik manual menghentikannya lewat
  // pickupManual; tombol target memulai ulang lewat refineNonce.
  useEffect(() => {
    if (screen !== "setpickup" || pickupLocating || pickupManual) return undefined;
    const cur = pickupRef.current;
    if (!cur?.mine || !(Number(cur.accuracy) > PICKUP_TARGET_ACCURACY_M)) return undefined;
    let cancelled = false;
    const stop = refinePickupEstimate((est) => {
      if (cancelled || pickupManualRef.current) return;
      const now = pickupRef.current;
      if (!now?.mine) return;
      setPickup({
        address: est.label || now.address || tt("tbk.myLocation"),
        label: est.short || now.label || tt("tbk.myLocation"),
        lat: est.lat, lng: est.lon, mine: true,
        displayLat: est.displayLat ?? est.lat, displayLng: est.displayLon ?? est.lon,
        snappedToRoad: Boolean(est.snappedToRoad),
        accuracy: est.accuracy, estimated: Boolean(est.estimated),
      });
      if (est.final) savePrecisePickup(
        { label: est.label || now.address, short: est.short || now.label, lat: est.lat, lon: est.lon, snappedToRoad: Boolean(est.snappedToRoad) },
        est.accuracy
      );
    }, {
      targetAccuracyM: PICKUP_TARGET_ACCURACY_M,
      maxMs: 60000,
      seed: { lat: cur.lat, lon: cur.lng, accuracy: cur.accuracy },
      // Snap jalan hasil akhir dipertahankan lengket selama
      // refine, tidak bolak-balik ke estimasi mentah.
      seedSnap: cur.snappedToRoad ? { lat: cur.lat, lon: cur.lng } : null,
    });
    return () => { cancelled = true; stop(); };
    // pickup sengaja tidak jadi dependensi: seed cukup sekali
    // per masuk layar/target, update live lewat pickupRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, pickupLocating, pickupManual, refineNonce]);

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
      } else showNotice(tt("tbk.saveFailed"));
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
    } else showNotice(tt("tbk.saveFailed"));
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
        const saved = res.data?.place || {};
        setSavedPlaces((prev) => [...prev.filter((x) => (x.category || x.name) !== category),
          { ...p, id: saved.id, name: category, category, label: category }]);
        showNotice(tt("tbk.savedToast", { name: category }));
      } else showNotice(tt("tbk.saveFailed"));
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
    else setPromoCheck({ failed: true });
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
      return "";
    }
    // Voucher bisa dipakai bila ganti ke Cepat tab ini (min tarif
    // terpenuhi di Cepat tapi tidak di Hemat) -> sheet ganti layanan.
    const cepat = servicesForTab(tab).find((s) => s.tier === "cepat");
    const cepatFare = fares[cepat.id];
    if (selectedService !== cepat.id && cepatFare != null
      && promoAppliesToService(promo, cepat.id) && promoMeetsMinOrder(promo, cepatFare)) {
      setPendingPromo({ promo, targetService: cepat.id });
      setSheet("switch");
      return "";
    }
    return entry.reason || tt("tbk.voucherNotEligible");
  }

  function swapPoints() {
    if (!pickup || !destination) return;
    setPickup({ ...destination, mine: false });
    setDestination({ ...pickup, mine: false });
    setStops((prev) => [...prev].reverse());
    pickupManualRef.current = true;
    setPickupManual(true);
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
    pickupManualRef.current = false;
    setPickupManual(false);
    setRefineNonce(Date.now());
    const onFix = (fix) => {
      const cur = pickupRef.current;
      if (cur && !cur.mine) return;
      setPickup({
        address: cur?.address || tt("tbk.myLocation"),
        label: cur?.label || tt("tbk.myLocation"),
        lat: fix.lat, lng: fix.lon, mine: true, accuracy: fix.accuracy, estimated: Boolean(fix.estimated),
      });
    };
    locatePrecise(tt("tbk.myLocation"), onFix, { targetAccuracyM: PICKUP_TARGET_ACCURACY_M, maxWaitMs: 30000 }).then((res) => {
      if (!res?.place) return;
      savePrecisePickup({ ...res.place, snappedToRoad: Boolean(res.snappedToRoad) }, res.accuracy);
      const cur = pickupRef.current;
      if (cur && !cur.mine) return;
      setPickup({
        address: res.place.label || "", label: res.place.short || res.place.label || "",
        lat: res.place.lat, lng: res.place.lon, mine: true, accuracy: res.accuracy, estimated: Boolean(res.estimated),
        displayLat: res.displayLat ?? res.place.lat, displayLng: res.displayLon ?? res.place.lon,
        snappedToRoad: Boolean(res.snappedToRoad),
      });
    }).catch(() => {});
  }

  if (!authed) {
    return (
      <div className={`tbk-app${dark ? " tbk-dark" : ""}`} aria-busy="true">
        <div className="tbk-auth-skeleton" role="status" aria-label={tt("tbk.loading")}>
          <span className="tbk-skel-bar w40" /><span className="tbk-skel-bar w85" />
          <span className="tbk-auth-skel-card" /><span className="tbk-skel-bar w65" />
        </div>
      </div>
    );
  }

  const firstName = (userName || "").trim().split(/\s+/)[0] || "";
  const hour = new Date().getHours();
  const greetKey = hour < 4 ? "tbk.greetNight" : hour < 11 ? "tbk.greetMorning" : hour < 15 ? "tbk.greetNoon" : hour < 19 ? "tbk.greetAfternoon" : "tbk.greetNight";

  return (
    <div className={`tbk-app${dark ? " tbk-dark" : ""}${navBack ? " tbk-nav-back" : ""}`}>
      {screen === "home" && (
        <HomeScreen
          tt={tt} lang={lang} dark={dark}
          firstName={firstName} greetKey={greetKey}
          pickup={pickup}
          recentPlaces={recentPlaces} savedPlaces={savedPlaces}
          onBookmark={toggleBookmark}
          onPickPlace={(p) => { rememberPlace(p); setDestination(placeOf(p)); setScreen("setpickup"); }}
          homePlace={savedByCategory("Rumah")}
          officePlace={savedByCategory("Kantor")}
          onBack={() => router.push("/beranda")}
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
          onRelocate={onTarget}
          onManualMove={() => { pickupManualRef.current = true; setPickupManual(true); }}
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
          total={total} discount={discount} pointsEarn={pointsEarn} fare={fare} appFee={APP_FEE}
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
          onSwap={swapPoints}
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
            if (retryDispatchLock.current) return;
            retryDispatchLock.current = true;
            try {
              const r = await apiFetch("/dispatch", { method: "POST", headers: customerHeaders(), body: { order_id: searching.orderId } }).catch(() => null);
              if (r?.ok) setSearching((prev) => ({ ...prev, dispatchFailed: false }));
              else showNotice(tt("tbk.dispatchRetryFailed"));
            } finally { retryDispatchLock.current = false; }
          }}
          onAssigned={(o) => router.push(`/dashboard/aktivitas?order=${encodeURIComponent(o.id)}`)}
          onGoHome={() => router.push("/beranda")}
        />
      )}

      {voucherOpen && (
        <VoucherPage
          tt={tt} lang={lang} tab={tab} selectedService={selectedService}
          entries={PROMOS.map(voucherEntry)}
          promoId={promoId} checking={promoChecking} checkFailed={Boolean(promoCheck?.failed)}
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
          <div className="tbk-sheet" role="dialog" aria-modal="true" aria-label={tt("tbk.close")} onClick={(e) => e.stopPropagation()}>
            <div className="tbk-handle" />
            <h2>{tt("tbk.splitTitle")}</h2>
            <p>{tt("tbk.splitBody")}</p>
            <button type="button" className="tbk-sheet-btn" onClick={() => setSheet(null)}>{tt("tbk.close")}</button>
          </div>
        </div>
      )}
      {sheet === "switch" && pendingPromo && (
        <div className="tbk-scrim" onClick={() => setSheet(null)}>
          <div className="tbk-sheet" role="dialog" aria-modal="true" aria-label={tt("tbk.close")} onClick={(e) => e.stopPropagation()}>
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
      {offline ? <div className="tbk-offline-banner" role="alert">{tt("tbk.offline")}</div> : null}
      {notice ? <div className={`tbk-toast${screen === "service" ? " tbk-toast--service" : ""}`} role="status">{notice}</div> : null}
    </div>
  );
}

// ---------- Layar 1: Mau pergi ----------
// Rebuild monokrom: header polos sapaan + "Mau pergi" (hero
// ilustrasi langit/kampanye dibuang), banner voucher chip abu,
// kartu berisi peta mini abu + cari inline + chip simpan +
// riwayat. Pull-to-refresh elastis dipertahankan.
// Kotak/chip info akurasi GPS dihapus dari semua layar customer
// (Diioskyy 1 Jan 2027); logika GPS target <=4 m tetap jalan
// di belakang layar, akurasi hanya tidak ditampilkan lagi.
function HomeScreen({ tt, lang, dark, firstName, greetKey, pickup, recentPlaces, savedPlaces, onBookmark, onPickPlace, homePlace, officePlace, onBack, onSetPickup, onPickRecent, onSaveChip, onVoucher }) {
  const scrollRef = useRef(null);
  const pullRef = useRef({ startY: null, dy: 0 });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const seqRef = useRef(0);
  const promo = PROMOS[0];

  // Cari tujuan inline seperti pratinjau: ketikan menyaring daftar
  // di kartu yang sama (hasil TomTom asli, bukan pindah layar).
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) {
      seqRef.current += 1; // batalkan hasil pencarian yang masih terbang
      setResults([]); setSearching(false); setSearched(false);
      return undefined;
    }
    // Satu keadaan pada satu waktu (temuan uji login 18 Des 2026):
    // hasil/status "tidak ditemukan" kueri lama dibersihkan begitu
    // ketikan baru mulai dicari, jadi "Mencari alamat…" tidak pernah
    // tampil bersamaan dengan "Alamat tidak ditemukan".
    setResults([]);
    setSearched(false);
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
      <header className="tbk-hero">
        <button type="button" className="tbk-chip-back tbk-hero-back" onClick={onBack} aria-label={tt("tbk.back")}>
          <Icon name="back" size={21} />
        </button>
        <p className="tbk-hero-sub">{tt(greetKey, { name: firstName })}</p>
        <h1 className="tbk-hero-greet">{tt("tbk.wantGo", { name: firstName })}</h1>
      </header>

      <button type="button" className="tbk-home-voucher" onClick={onVoucher}>
        <span className="tbk-home-voucher-icon">
          <Icon name="ticket" size={22} />
        </span>
        <span className="tbk-home-voucher-body">
          <strong>{lang === "en" ? promo.title_en : promo.title} {tt("tbk.voucherFor", { service: lang === "en" ? promo.serviceLabel_en : promo.serviceLabel }).replace(/^Buat/, "buat").replace(/^For/, "for")}</strong>
          <small>{tt("tbk.bannerSub", { min: formatRupiah(promo.minOrder) })}</small>
        </span>
        <Icon name="chevron" size={20} />
      </button>

      <main className="tbk-main-card">
        <div className="tbk-home-map" onClick={onSetPickup} role="button" tabIndex={0} aria-label={tt("tbk.setPickup")}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSetPickup(); } }}>
          <div className="tbk-home-map-inner">
            <TomTomMap
              pickup={pickup ? { lat: pickup.displayLat ?? pickup.lat, lon: pickup.displayLng ?? pickup.lng, label: pickup.label } : null}
              dest={null} route={null} height={150} dark={dark} hideControls oneFingerPan pinStyle="dot" mono
              accuracyCircle={pickup?.mine && pickup.accuracy ? { lat: pickup.displayLat ?? pickup.lat, lon: pickup.displayLng ?? pickup.lng, radiusM: Math.ceil(pickup.accuracy) } : null}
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
          {!searching && results.length === 0 && !searched && shownRecent.length === 0 && (
            <p className="tbk-no-result">{q ? tt("tbk.noResults") : tt("tbk.recentEmpty")}</p>
          )}
          {!searching && results.length === 0 && !searched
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
    if (q.length < 3) {
      seqRef.current += 1; // batalkan hasil pencarian yang masih terbang
      setResults([]); setSearching(false); setSearched(false);
      return undefined;
    }
    // Satu keadaan pada satu waktu (temuan uji login 18 Des 2026):
    // hasil/status "tidak ditemukan" kueri lama dibersihkan begitu
    // ketikan baru mulai dicari, jadi "Mencari alamat…" tidak pernah
    // tampil bersamaan dengan "Alamat tidak ditemukan".
    setResults([]);
    setSearched(false);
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
            <button type="button" className="tbk-search-clear" onClick={() => setQuery("")} aria-label={tt("tbk.close")}><Icon name="x" size={16} /></button>
          ) : null}
        </div>
      </div>
      {(mode === "pickup" || mode === "dest") && (
        <button type="button" className="tbk-search-maprow" onClick={onUseMap}>
          <span className="tbk-hist-clock"><Icon name="pin" size={16} /></span>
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
            <span className="tbk-hist-clock"><Icon name="pin" size={16} /></span>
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
function SetPickupScreen({ tt, dark, pickup, pickupLocating, onRelocate, onManualMove, onBack, onEdit, onNote, onConfirm }) {
  // Titik tampil (displayLat/Lng) sudah distabilkan di sumber
  // GPS; center di sini lapisan kedua: kamera hanya bergerak
  // bila titik tampil bergeser >=5 m dari yang sedang terlihat,
  // paling cepat tiap 2,5 detik (lompatan >=25 m langsung),
  // dianimasikan ease sekali — pin tidak jumping mengikuti
  // jitter estimasi. Estimasi terbaik tetap di pickup dan
  // itulah yang dikonfirmasi bila titik belum manual.
  const dispOf = (pk) => (pk
    ? { lat: pk.displayLat ?? pk.lat, lng: pk.displayLng ?? pk.lng } : null);
  const [center, setCenter] = useState(() => dispOf(pickup));
  const [manualMoved, setManualMoved] = useState(false);
  const displayRef = useRef(dispOf(pickup));
  const lastCamRef = useRef(0);
  const camTimerRef = useRef(null);
  const pendingDispRef = useRef(null);
  const [label, setLabel] = useState(pickup?.label || pickup?.address || "");
  const [address, setAddress] = useState(pickup?.address || "");
  const [focusNonce, setFocusNonce] = useState(0);
  // Keadaan animasi pin: idle -> dragging (pin terangkat, garis
  // titik-titik ke titik persis) -> settling (turun memantul lembut).
  const [pinState, setPinState] = useState("idle");
  const settleTimerRef = useRef(null);
  const timerRef = useRef(null);
  const geocodedForRef = useRef("");
  const movedRef = useRef(false);

  const applyReverse = useCallback((lat, lng) => {
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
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
  const labelPosRef = useRef(null);
  const applyDisplay = useCallback((disp) => {
    displayRef.current = disp;
    pendingDispRef.current = null;
    lastCamRef.current = Date.now();
    setCenter(disp);
    setFocusNonce(Date.now());
  }, []);
  useEffect(() => {
    if (!pickup || movedRef.current) return;
    const disp = dispOf(pickup);
    if (!displayRef.current) {
      // Titik pertama tiba sesudah mount: tampilkan + geser
      // kamera sekali ke sana.
      applyDisplay(disp);
    } else {
      const dist = distanceMeters(
        { lat: displayRef.current.lat, lon: displayRef.current.lng },
        { lat: disp.lat, lon: disp.lng }
      );
      if (dist >= 5) {
        const wait = 2500 - (Date.now() - lastCamRef.current);
        if (dist >= 25 || wait <= 0) {
          clearTimeout(camTimerRef.current);
          applyDisplay(disp);
        } else {
          // Tahan dulu: terapkan estimasi TERBARU sekali saja
          // sesudah jeda, bukan flyTo berulang tiap sampel.
          pendingDispRef.current = disp;
          clearTimeout(camTimerRef.current);
          camTimerRef.current = setTimeout(() => {
            if (!movedRef.current && pendingDispRef.current) {
              applyDisplay(pendingDispRef.current);
            }
          }, wait);
        }
      } else {
        pendingDispRef.current = null;
        clearTimeout(camTimerRef.current);
      }
    }
    // Penyempurnaan GPS menggeser titik live: label jalan
    // diperbarui hanya bila titik berpindah berarti (>15 m)
    // dari posisi label terakhir, tanpa spam reverse geocode.
    const labelStale = labelPosRef.current
      && distanceMeters(
        { lat: labelPosRef.current.lat, lon: labelPosRef.current.lng },
        { lat: pickup.lat, lon: pickup.lng }
      ) > 15;
    if (labelStale) {
      labelPosRef.current = { lat: pickup.lat, lng: pickup.lng };
      applyReverse(pickup.lat, pickup.lng);
    } else if (pickup.label && pickup.label !== tt("tbk.myLocation")) {
      if (!labelPosRef.current) labelPosRef.current = { lat: pickup.lat, lng: pickup.lng };
      setLabel(pickup.label);
      setAddress(pickup.address || pickup.label);
    } else if (!labelPosRef.current
      || distanceMeters(
        { lat: labelPosRef.current.lat, lon: labelPosRef.current.lng },
        { lat: pickup.lat, lon: pickup.lng }
      ) > 15) {
      // Label masih cadangan "Lokasi saya" (jalan tak bernama /
      // geocode kosong — tetap jujur, tidak mengarang): coba
      // lagi hanya bila titik bergeser berarti, bukan tiap
      // sampel GPS (spam TomTom + label berkedip).
      labelPosRef.current = { lat: pickup.lat, lng: pickup.lng };
      applyReverse(pickup.lat, pickup.lng);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickup]);

  // Hanya seretan pengguna sungguhan yang menandai titik manual.
  // moveend programatik (flyTo mengikuti fix GPS live, resize,
  // padding pin) diabaikan: center tetap persis titik GPS sehingga
  // chip akurasi tetap tampil dan fix berikutnya tetap
  // menyinkronkan titik jemput. Titik manual pengguna sebaliknya
  // tidak pernah ditimpa GPS (movedRef dicek efek pickup di atas).
  function onMoveEnd(c, meta) {
    const userMoved = Boolean(meta?.dragged)
      || Boolean(meta?.user && (!pickup
        || distanceMeters({ lat: pickup.lat, lon: pickup.lng }, { lat: c.lat, lon: c.lng }) > 5));
    if (!userMoved) return;
    movedRef.current = true;
    setManualMoved(true);
    clearTimeout(camTimerRef.current);
    pendingDispRef.current = null;
    displayRef.current = c;
    lastCamRef.current = Date.now();
    if (onManualMove) onManualMove();
    setPinState("settling");
    clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => setPinState("idle"), 480);
    setCenter(c);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      applyReverse(c.lat, c.lng);
    }, 450);
  }

  useEffect(() => () => {
    clearTimeout(settleTimerRef.current);
    clearTimeout(camTimerRef.current);
  }, []);

  // Tombol target: satu-satunya jalan mereset titik manual kembali
  // ke titik GPS. Kamera terbang ke pickup (padding pin membuat
  // ujung pin tepat di titik itu), center/label/chip akurasi
  // kembali seperti titik GPS; moveend programatik flyTo ini tetap
  // diabaikan onMoveEnd sehingga tidak mengunci titik manual.
  function onTargetPickup() {
    if (!pickup?.mine) return;
    movedRef.current = false;
    setManualMoved(false);
    setPinState("idle");
    clearTimeout(camTimerRef.current);
    applyDisplay(dispOf(pickup));
    if (pickup.label && pickup.label !== tt("tbk.myLocation")) {
      setLabel(pickup.label);
      setAddress(pickup.address || pickup.label);
    } else {
      geocodedForRef.current = "";
      applyReverse(pickup.lat, pickup.lng);
    }
    // Sekalian akuratkan ulang GPS target 4 m; fix membaik
    // menyinkronkan center/chip lewat efek pickup di atas.
    if (onRelocate) onRelocate();
  }

  const shownLabel = label && label !== tt("tbk.myLocation") ? label : "";
  // Titik posisi/lingkaran akurasi/denyut memakai koordinat
  // tampil yang stabil (bukan estimasi mentah tiap sampel);
  // saat manual, titik posisi tetap di posisi GPS tampil,
  // bukan mengikuti pin manual.
  const selfPoint = manualMoved && pickup ? dispOf(pickup) : center;
  const mapAccuracy = useMemo(() => (pickup?.mine && pickup.accuracy && selfPoint
    ? { lat: selfPoint.lat, lon: selfPoint.lng, radiusM: Math.ceil(pickup.accuracy) } : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [pickup?.mine, pickup?.accuracy, selfPoint?.lat, selfPoint?.lng]);
  const mapSelf = useMemo(() => (pickup?.mine && selfPoint
    ? { lat: selfPoint.lat, lon: selfPoint.lng, label: tt("tbk.myLocation") } : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [pickup?.mine, selfPoint?.lat, selfPoint?.lng]);
  const mapPulse = useMemo(() => (pickup?.mine && selfPoint
    ? { lat: selfPoint.lat, lon: selfPoint.lng } : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [pickup?.mine, selfPoint?.lat, selfPoint?.lng]);
  return (
    <div className="tbk-setpickup">
      <div className="tbk-map-full">
        <TomTomMap
          pickup={null} dest={null} route={null} height="100%" dark={dark}
          hideControls oneFingerPan preserveCamera cameraKey="setpickup" mono
          initialCenter={center ? { lat: center.lat, lon: center.lng } : null}
          initialZoom={15.5}
          focusPoint={center && focusNonce ? { lat: center.lat, lon: center.lng, nonce: focusNonce } : null}
          accuracyCircle={mapAccuracy}
          selfLocation={mapSelf}
          selfCompact
          pulsePoint={mapPulse}
          onMoveEnd={onMoveEnd}
          onUserMoveStart={() => {
            movedRef.current = true;
            setManualMoved(true);
            clearTimeout(camTimerRef.current);
            pendingDispRef.current = null;
            if (onManualMove) onManualMove();
            clearTimeout(settleTimerRef.current);
            setPinState("dragging");
          }}
          centerPinRatio={0.33}
        />
      </div>
      <div className={`tbk-center-pin tbk-center-pin--${pinState}`} aria-hidden="true">
        <span className="tbk-center-pin-dot"><Icon name="nav" size={25} /></span>
        <span className="tbk-center-pin-stem" />
        <span className="tbk-center-pin-guide" />
        <span className="tbk-center-pin-ground" />
        <span className="tbk-center-pin-label">{tt("tbk.pickupPoint")}</span>
      </div>
      <div className="tbk-setpickup-sheet">
        <button type="button" className="tbk-chip-back tbk-setpickup-back" onClick={onBack} aria-label={tt("tbk.back")}>
          <Icon name="back" size={21} />
        </button>
        {pickup?.mine && (
          <button type="button" className="tbk-chip-back tbk-setpickup-target" onClick={onTargetPickup} aria-label={tt("tbk.target")}>
            <Icon name="target" size={22} />
          </button>
        )}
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
        {/* Kotak info akurasi dihapus dari layar ini atas
            permintaan Diioskyy 1 Jan 2027; estimasi/target 4 m
            tetap berjalan di belakang layar. */}
        <button
          type="button" className="tbk-cta" disabled={!center}
          onClick={() => center && onConfirm({
            address: address || shownLabel || tt("tbk.myLocation"),
            label: shownLabel || address || tt("tbk.myLocation"),
            // Belum manual: konfirmasi estimasi GPS terbaik di
            // belakang layar (bisa <=5 m dari titik tampil yang
            // ditahan deadband); manual: titik pin persis.
            lat: !manualMoved && pickup?.mine ? pickup.lat : center.lat,
            lng: !manualMoved && pickup?.mine ? pickup.lng : center.lng,
            mine: Boolean(!manualMoved && pickup?.mine),
            accuracy: pickup?.accuracy ?? null,
          })}
        >{!center && pickupLocating ? tt("tbk.locating") : tt("tbk.confirmPickup")}</button>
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
    total, discount, pointsEarn, fare, appFee, paymentMethod, walletBalance, voucherPillLabel, promoApplied, scheduledAt,
    submitting, submitError, createdOrderId, tooFar, refitNonce, focusPoint,
    onBack, onEditPickup, onEditDest, onAddStop, onRemoveStop, onSwap, onSplit, onTripType, onTarget,
    onPayment, onVoucher, onSchedule, onRemoveSchedule, onMore, onRetry, onSubmit, onViewActivity,
  } = props;

  const sheetRef = useRef(null);
  const topRef = useRef(null);
  const card1Ref = useRef(null);
  const card2Ref = useRef(null);
  const tabsRef = useRef(null);
  const dragRef = useRef(null);
  const scrollRef = useRef(null);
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
  const footerHRef = useRef(142);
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
    const measure = () => { footerHRef.current = el.offsetHeight; setFooterH(el.offsetHeight); };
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
    if (!drag || !tabs || !scroll) return;
    const cs = getComputedStyle(scroll);
    // Catatan tarif kini anak scroll, ikut terhitung di loop.
    let h = drag.offsetHeight + tabs.offsetHeight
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
    // Tengah: kartu CEPAT/HEMAT utuh + bagian kartu kedua
    // (Comfort/XL) setinggi ±112px yang benar-benar terlihat di
    // atas footer dan bisa diklik (judul/meta/harga), bukan
    // intipan belasan px yang tertutup footer (sisa temuan uji
    // login 18 Des 2026: klik awal XL tertutup footer). Di layar
    // pendek ruangnya tidak cukup untuk itu + jarak ke detent
    // penuh, jadi dibatasi sheetH-24: bagian kartu kedua yang
    // terlihat tetap puluhan px dan bisa diklik, rincian tarif
    // di bawahnya terpotong clip-path di tepi footer.
    const card1 = card1Ref.current;
    const card2 = card2Ref.current;
    const midNeeded = card2
      ? card2.offsetTop + Math.min(112, card2.offsetHeight)
      : card1 ? card1.offsetTop + card1.offsetHeight + 34 : 0;
    const midVisible = Math.min(
      Math.max(120, sheetH - 24),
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
    sheet.style.transition = animate
      ? "transform .22s cubic-bezier(.22,1,.36,1), clip-path .22s cubic-bezier(.22,1,.36,1)"
      : "none";
    sheet.style.transform = `translate3d(0, ${y}px, 0)`;
    // Isi sheet dipotong persis di tepi atas footer: dasar sheet
    // bergeser y px ke bawah footer, jadi y px terbawah sheet
    // tidak pernah tampil (rincian tarif tidak bocor di bawah
    // tombol Pesan di detent tengah/peek maupun saat seret/snap,
    // dan area terpotong tidak menerima klik). Di detent penuh
    // y=0, tanpa potongan, rincian digulir di dalam sheet.
    sheet.style.clipPath = y > 0 ? `inset(0 0 ${y}px 0)` : "none";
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
    // Toast duduk tepat di atas tepi sheet yang tampil (bukan
    // menimpa tepi/isi sheet) di detent mana pun.
    document.documentElement.style.setProperty(
      "--tbk-toast-bottom",
      `${footerHRef.current + Math.max(0, sheet.offsetHeight - y) + 12}px`,
    );
  }, [detents]);

  function toggleSheet() {
    const d = detents();
    const next = detentRef.current === "full" ? "mid" : detentRef.current === "peek" ? "mid" : "full";
    detentRef.current = next;
    // Turun dari penuh lewat ketuk pegangan: isi kembali ke atas
    // seperti akhir seretan, supaya detent tengah selalu
    // menampilkan kartu dari awal (bukan rincian tarif hasil
    // guliran di detent penuh).
    if (next !== "full" && scrollRef.current) scrollRef.current.scrollTop = 0;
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

  // Varian kedua (T-Bike Comfort / T-Car XL) terpilih -> sheet naik
  // penuh supaya kartunya tidak terpotong footer di posisi tengah
  // (temuan uji login 18 Des 2026: kartu XL terpotong + rincian
  // tarif di bawah tombol Pesan). Seretan manual sesudahnya tetap
  // bebas; efek ini hanya jalan saat pilihan berubah.
  const secondId = second?.id;
  useEffect(() => {
    if (!secondId || selectedService !== secondId) return;
    if (gestureRef.current?.active || detentRef.current === "full") return;
    detentRef.current = "full";
    applyPos(detents().full, true);
  }, [selectedService, secondId, detents, applyPos]);

  useEffect(() => () => {
    document.documentElement.style.removeProperty("--tbk-toast-bottom");
  }, []);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return undefined;

    function onStart(e) {
      const touch = e.touches[0];
      const sc = scrollRef.current;
      gestureRef.current = {
        active: true, axis: null, mode: null,
        startX: touch.clientX, startY: touch.clientY,
        startPos: posRef.current ?? detents().mid,
        lastY: touch.clientY, lastT: performance.now(), velocity: 0,
        moved: false, detents: detents(),
        scrollTop0: sc ? sc.scrollTop : 0,
        scrollMax: sc ? Math.max(0, sc.scrollHeight - sc.clientHeight) : 0,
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
        // Di detent penuh isi sheet bisa lebih tinggi dari ruangnya
        // (kartu XL/Comfort + rincian tarif): seretan ke atas
        // menggulir isi, seretan ke bawah menggulir balik dulu
        // sebelum sheet ikut turun — rincian tarif selalu terjangkau
        // di dalam sheet, tidak tertutup footer.
        if (!g.mode) {
          const atFull = g.startPos <= (g.detents?.full ?? 0) + 1;
          g.mode = atFull && ((dy < 0 && g.scrollTop0 < g.scrollMax)
            || (dy > 0 && g.scrollTop0 > 0)) ? "scroll" : "sheet";
        }
        if (g.mode === "scroll") {
          const sc = scrollRef.current;
          if (sc) sc.scrollTop = Math.min(g.scrollMax, Math.max(0, g.scrollTop0 - dy));
          // Isi sudah mentok atas dan jari masih turun: sisa
          // seretan menggerakkan sheet dalam gerakan yang sama.
          const excess = dy - g.scrollTop0;
          if (excess > 0) {
            const d = g.detents || detents();
            g.sheetMoved = true;
            const now = performance.now();
            if (now > g.lastT) g.velocity = (touch.clientY - g.lastY) / (now - g.lastT);
            applyPos(Math.min(d.peek, Math.max(d.full, excess)), false);
          }
          g.lastY = touch.clientY;
          g.lastT = performance.now();
          return;
        }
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
      if (g.mode === "scroll" && !g.sheetMoved) { detentRef.current = "full"; return; }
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
      // Turun dari penuh: isi kembali ke atas supaya posisi tengah/
      // peek selalu menampilkan tab + kartu pertama seperti semula.
      if (target !== "full" && scrollRef.current) scrollRef.current.scrollTop = 0;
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

  // Jam sampai segar selama sheet terbuka (tick 30 dtk).
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  // Estimasi asli: durasi rute TomTom (route.durationMin dari
  // travelTimeInSeconds). Jam sampai = jam berangkat acuan +
  // durasi (sekarang, atau jam jemput terjadwal T-Car). Menit
  // jemput tidak dikarang: belum ada data dispatch customer.
  const durationMin = route?.durationMin ?? null;
  const arriveClock = arrivalClock(scheduledAt || new Date(nowTick), durationMin);
  const tripEstimate = durationMin != null
    ? `${lang === "en" ? "Trip" : "Perjalanan"} \u00b1${tt("tbk.minutes", { min: durationMin })}${arriveClock ? ` \u00b7 ${lang === "en" ? "arrive" : "sampai"} ${arriveClock}` : ""}`
    : "";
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
  // Chip di atas sheet detent tengah, tetapi tidak boleh naik
  // menimpa kartu alamat/banner di layar pendek (detent tengah
  // kini lebih tinggi supaya kartu kedua terlihat bisa diklik).
  const chipsBottom = Math.min(
    footerH + midVisibleH + 13,
    Math.max(footerH + 80, vh - sheetTop - 42),
  );
  // Ruang chip di antara banner dan sheet detent tengah tidak
  // cukup (layar pendek T-Car): chip tengah disembunyikan dan
  // chip kembali/target duduk di sudut atas sheet, bukan
  // terpotong tepi sheet.
  const chipsSqueezed = (vh - chipsBottom + 13) - (vh - footerH - midVisibleH) > 20;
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
    : displayMethod === "QRIS" ? tt("tbk.qrisHint") : tt("tbk.cashFooterSub");

  const mapPickup = useMemo(
    () => (pickup ? { lat: pickup.displayLat ?? pickup.lat, lon: pickup.displayLng ?? pickup.lng, label: pickup.label } : null),
    [pickup?.lat, pickup?.lng, pickup?.displayLat, pickup?.displayLng, pickup?.label],
  );
  const mapDest = useMemo(
    () => (destination ? { lat: destination.lat, lon: destination.lng, label: destination.label } : null),
    [destination?.lat, destination?.lng, destination?.label],
  );
  const mapAccuracy = useMemo(
    () => (pickup?.mine && pickup.accuracy
      ? { lat: pickup.displayLat ?? pickup.lat, lon: pickup.displayLng ?? pickup.lng, radiusM: Math.ceil(pickup.accuracy) } : null),
    [pickup?.mine, pickup?.accuracy, pickup?.lat, pickup?.lng, pickup?.displayLat, pickup?.displayLng],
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
          height="100%" dark={dark} hideControls oneFingerPan preserveCamera pinStyle="preview" mono
          cameraKey={mapCameraKey}
          fitPadding={mapFitPadding}
          accuracyCircle={mapAccuracy}
          focusPoint={focusPoint}
          refitNonce={refitNonce || null}
          animateRoute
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
          <div className="tbk-addr-actions">
            {stops.length < MAX_STOPS && (
              <button type="button" className="tbk-add-pill" onClick={onAddStop}>
                <span className="tbk-add-plus">+</span>{tt("tbk.addStop")}
              </button>
            )}
            <button type="button" className="tbk-swap-btn" onClick={onSwap} aria-label={tt("tbk.swapPoints")}>
              <Icon name="swap" size={17} />
            </button>
          </div>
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
        className={`tbk-map-chips${chipsSqueezed ? " tbk-map-chips--squeezed" : ""}`} ref={chipsRef}
        style={{ bottom: chipsBottom }}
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
                    <VehicleArt kind={tab === "bike" ? "bike" : "car"} />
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
                      <span className="tbk-tier-desc">{desc}{tripEstimate ? ` \u00b7 ${tripEstimate}` : ""}</span>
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
                      ? <VehicleArt kind="bike" />
                      : <VehicleArt kind="car" />}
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
                    <span className="tbk-svc-desc">{tab === "bike" ? tt("tbk.comfortDesc") : tt("tbk.xlDesc")}{tripEstimate ? ` \u00b7 ${tripEstimate}` : ""}</span>
                  </span>
                  {priceRow(second)}
                </button>
              </div>
            </>
          )}
        {fare != null && total != null && (
          <div className="tbk-fare-detail" aria-label={lang === "en" ? "Fare details" : "Rincian tarif"}>
            <div className="tbk-fare-row">
              <span>{lang === "en" ? "Route" : "Rute"}</span>
              <b>{[distChip, tripEstimate].filter(Boolean).join(" \u00b7 ") || "\u2014"}</b>
            </div>
            <div className="tbk-fare-row">
              <span>{lang === "en" ? "Fare" : "Tarif perjalanan"}</span>
              <b>{formatRupiah(fare)}</b>
            </div>
            <div className="tbk-fare-row">
              <span>{tt("tbk.searchAppFee")}</span>
              <b>{formatRupiah(appFee)}</b>
            </div>
            {discount > 0 && (
              <div className="tbk-fare-row">
                <span>{tt("tbk.searchVoucher")}</span>
                <b>-{formatRupiah(discount)}</b>
              </div>
            )}
            <div className="tbk-fare-row tbk-fare-row--total">
              <span>{tt("tbk.searchTotal")}</span>
              <b>{formatRupiah(total)}</b>
            </div>
          </div>
        )}
          {/* Catatan tarif di DALAM guliran, sesudah rincian: bila
              dipin di dasar sheet, di detent tengah layar pendek
              stripnya menyembul di atas footer menutupi kartu
              Comfort/XL sehingga kliknya tertutup (360x740). */}
          <p className="tbk-tariff-note">
            <Icon name="doc" size={17} /> {tt("tbk.tariffNote")}
          </p>
        </div>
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
          <button type="button" className="tbk-order-btn" disabled={orderDisabled} aria-busy={submitting} onClick={onSubmit}>
            <span className="tbk-order-lbl">
              {submitting ? <><span className="tbk-spinner" aria-hidden="true" />{tt("tbk.ordering")}</> : tt("tbk.order")}
            </span>
            <span className="tbk-order-total">
              {discount > 0 && total != null && <s>{formatRupiah(total + discount)}</s>}
              {total != null ? formatRupiah(total) : "\u2014"}
              {pointsEarn > 0 && (
                <span className="tbk-order-points">{tt("tbk.pointsEarn", { points: pointsEarn })}</span>
              )}
            </span>
            <span className="tbk-order-arr"><Icon name="arrowRight" size={18} /></span>
          </button>
        </div>
      </footer>
    </div>
  );
}

// ---------- Halaman Voucher layar penuh ----------
function VoucherPage({ tt, lang, tab, selectedService, entries, promoId, checking, checkFailed, onBack, onUse, onRemove }) {
  const [useMessage, setUseMessage] = useState("");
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
            <button type="button" className="tbk-pakai-btn" onClick={() => setUseMessage(onUse(promo) || "")}>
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
        <p className="tbk-voucher-head-note">{tt("tbk.promoCodeUnavailable")}</p>
      </header>
      <div className="tbk-voucher-scroll">
        {checking && <p className="tbk-vouch-note">{tt("tbk.voucherChecking")}</p>}
        {checkFailed && !checking && <p className="tbk-vouch-note" role="status">{tt("tbk.voucherCheckFailed")}</p>}
        {useMessage && <p className="tbk-vouch-note" role="alert">{useMessage}</p>}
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
      <div className="tbk-sheet tbk-pay-sheet" role="dialog" aria-modal="true" aria-label={tt("tbk.payTitle")} onClick={(e) => e.stopPropagation()}>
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
              <span className="tbk-poin-auto">{tt("tbk.pointsAuto")}</span>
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
      <div className="tbk-schedule-sheet" role="dialog" aria-modal="true" aria-label={tt("tbk.scheduleTitle")} onClick={(e) => e.stopPropagation()}>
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
          {!valid && <p className="tbk-schedule-note" role="status">{tt("tbk.scheduleTooSoon")}</p>}
          <div className="tbk-schedule-actions">
            {initial
              ? <button type="button" className="tbk-sched-cancel" onClick={onRemove}>{tt("tbk.removeSchedule")}</button>
              : <button type="button" className="tbk-sched-cancel" onClick={onClose}>{tt("tbk.cancel")}</button>}
            <button type="button" className="tbk-sched-set" disabled={!valid} onClick={() => valid && onSet(chosen)}>
              {tt("tbk.setSchedule")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
