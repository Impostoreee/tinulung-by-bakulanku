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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";
import { t } from "../lib/i18n";
import { getAccount, getSession, syncSessionFromServer } from "../lib/dashboard";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import {
  locatePrecise, readPrecisePickup, routeVia, savePrecisePickup,
  geocodeAddress, reverseGeocode, distanceMeters,
} from "../lib/tomtom";
import { PROMOS, findPromo, promoAppliesToService, promoMeetsMinOrder, calculateDiscount } from "../lib/promos";
import { fetchSavedPlaces } from "./savedPlaces";
import TomTomMap from "./TomTomMap";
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
  const paths = {
    back: <path d="M15 5l-7 7 7 7" />,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
    home: <><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /></>,
    briefcase: <><rect x="3" y="8" width="18" height="12" rx="2" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
    pin: <><path d="M12 21s-7-5.5-7-11a7 7 0 1 1 14 0c0 5.5-7 11-7 11Z" /><circle cx="12" cy="10" r="2.6" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
    wallet: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M16 12.5h5" /></>,
    cash: <><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="3" /></>,
    qr: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M18 18h3v3h-3z" /></>,
    ticket: <><path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6Z" /><path d="M13 5v2M13 11v2M13 17v2" /></>,
    scissors: <><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M8.5 7.5 20 19M8.5 16.5 20 5" /></>,
    chevron: <path d="m9 5 7 7-7 7" />,
    plus: <path d="M12 5v14M5 12h14" />,
    x: <path d="M6 6l12 12M18 6 6 18" />,
    bike: <><circle cx="5.5" cy="17.5" r="3" /><circle cx="18.5" cy="17.5" r="3" /><path d="M8.5 17.5h7M15.5 17.5 13 9h-2.5M10.5 9 8 17.5M13 9l3.5 3h2" /></>,
    car: <><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" /><circle cx="7" cy="17" r="2" /><path d="M9 17h6" /><circle cx="17" cy="17" r="2" /></>,
    nav: <path d="M12 2 19 21l-7-4-7 4 7-19Z" />,
    swap: <path d="M7 4v13M4 14l3 3 3-3M17 20V7M14 10l3-3 3 3" />,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] || paths.pin}
    </svg>
  );
}

export default function TBikeApp() {
  const { lang } = useLanguage();
  const { theme } = useTheme();
  const dark = theme === "dark";
  const router = useRouter();
  const searchParams = useSearchParams();
  const tt = useCallback((key, vars) => {
    let s = t(lang, key);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  }, [lang]);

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
  useEffect(() => {
    const vv = window.visualViewport;
    const apply = () => {
      const h = vv ? vv.height : window.innerHeight;
      document.documentElement.style.setProperty("--tbk-vh", `${Math.round(h)}px`);
    };
    apply();
    vv?.addEventListener("resize", apply);
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", apply);
    return () => {
      vv?.removeEventListener("resize", apply);
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", apply);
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
    locatePrecise(t(lang, "tbk.myLocation")).then((res) => {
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

  const pointsKey = useMemo(() => {
    if (!pickup || !destination) return "";
    return [pickup, ...stops, destination].map((p) => `${p.lat},${p.lng}`).join(":");
  }, [pickup, destination, stops]);

  const loadRouteAndQuotes = useCallback(async () => {
    if (!pickup || !destination) return;
    const seq = ++routeSeq.current;
    setRouteState("loading");
    setQuotesState("loading");
    setRoute(null);
    setQuotes({});
    setFares({});
    const points = [pickup, ...stops, destination].map((p) => ({ lat: p.lat, lon: p.lng }));
    const r = await routeVia(points).catch(() => null);
    if (routeSeq.current !== seq) return;
    if (!r) {
      setRouteState("error");
      setQuotesState("error");
      return;
    }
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
      setQuotesState("error");
    }
  }, [pickup, destination, stops]);

  useEffect(() => {
    if (pointsKey) loadRouteAndQuotes();
    else {
      routeSeq.current += 1;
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

  const bestVoucher = fare == null ? null : PROMOS
    .filter((p) => !p.badge && promoAppliesToService(p, selectedService) && promoMeetsMinOrder(p, fare))
    .map((p) => ({ promo: p, d: calculateDiscount(p, fare).discount }))
    .sort((a, b) => b.d - a.d)[0] || null;
  const voucherPillLabel = promoApplies
    ? `-${formatRupiah(discount)}`
    : bestVoucher
      ? (lang === "en" ? bestVoucher.promo.title_en || bestVoucher.promo.title : bestVoucher.promo.title)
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
    const svc = servicesForTab(next).find((s) => s.tier === "cepat");
    setSelectedService(svc.id);
    setTabSkeleton(true);
    setTimeout(() => setTabSkeleton(false), 380);
  }

  function rememberPlace(p) {
    setRecentPlaces(saveTbkRecentPlace(p));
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
    if (pickup) goService();
    else setScreen("setpickup");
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
      eligible: serverEntry ? serverEntry.eligible : clientApplies,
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
      if (result.dispatchError) {
        setSubmitError(tt("tbk.dispatchFailed"));
        return;
      }
      if (result.scheduled) showNotice(tt("tbk.scheduledDone"));
      router.push("/dashboard/aktivitas");
    } catch (err) {
      setSubmitError(err?.message && err.message !== "no-order" ? err.message : tt("tbk.orderFailed"));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  function onTarget() {
    // Akuratkan GPS + reset peta ke rute (pratinjau).
    setRefitNonce(Date.now());
    locatePrecise(tt("tbk.myLocation")).then((res) => {
      if (!res?.place) return;
      savePrecisePickup(res.place, res.accuracy);
      setPickup({
        address: res.place.label || "", label: res.place.short || res.place.label || "",
        lat: res.place.lat, lng: res.place.lon, mine: true, accuracy: res.accuracy,
      });
      setFocusPoint({ lat: res.place.lat, lon: res.place.lon, nonce: Date.now() });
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
          recentPlaces={recentPlaces}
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
          onVoucher={() => { if (destination) openVoucher(); else { setSearchMode("dest"); setScreen("search"); } }}
        />
      )}
      {screen === "search" && (
        <SearchScreen
          tt={tt} mode={searchMode} pickup={pickup}
          recentPlaces={recentPlaces} savedPlaces={savedPlaces}
          onBack={() => setScreen(destination && searchMode !== "dest" ? "service" : "home")}
          onSelect={onSelectPlace}
          onUseMap={() => setScreen("setpickup")}
        />
      )}
      {screen === "setpickup" && (
        <SetPickupScreen
          tt={tt} dark={dark} pickup={pickup} pickupLocating={pickupLocating}
          onBack={() => setScreen(destination ? "service" : "home")}
          onConfirm={(p) => {
            setPickup(p);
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
          onTarget={onTarget}
          onPayment={() => setSheet("payment")}
          onVoucher={openVoucher}
          onSchedule={() => setSheet("schedule")}
          onRetry={loadRouteAndQuotes}
          onSubmit={onSubmit}
          onViewActivity={() => router.push("/dashboard/aktivitas")}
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
      {notice ? <div className="tbk-toast" role="status">{notice}</div> : null}
    </div>
  );
}

// ---------- Layar 1: Mau pergi ----------
function HomeScreen({ tt, lang, dark, tab, firstName, greetKey, hour, pickup, pickupLocating, recentPlaces, homePlace, officePlace, onBack, onSearch, onSetPickup, onPickRecent, onSaveChip, onVoucher }) {
  const scrollRef = useRef(null);
  const pullRef = useRef({ startY: null, dy: 0 });
  const night = hour >= 19 || hour < 4;
  const promo = PROMOS[0];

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
      scrollRef.current.style.transform = `translateY(${p.dy}px)`;
      scrollRef.current.style.transition = "none";
    }
  }
  function onTouchEnd() {
    if (!scrollRef.current) return;
    scrollRef.current.style.transition = "transform .35s cubic-bezier(.22,1,.36,1)";
    scrollRef.current.style.transform = "";
    pullRef.current.startY = null;
  }

  const mapLabel = pickupLocating && !pickup
    ? tt("tbk.locating")
    : pickup
      ? ((pickup.label || pickup.address) === tt("tbk.myLocation")
        ? tt("tbk.myLocation")
        : `${tt("tbk.myLocation")} · ${pickup.label || pickup.address}`)
      : tt("tbk.setPickup");

  return (
    <div className="tbk-home" ref={scrollRef} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <header className={`tbk-hero${night ? " tbk-hero--night" : ""}`}>
        <button type="button" className="tbk-chip-back tbk-chip-back--onhero tbk-hero-back" onClick={onBack} aria-label={tt("tbk.back")}>
          <Icon name="back" size={20} />
        </button>
        <div className="tbk-hero-text">
          <h1 className="tbk-hero-greet">{tt(greetKey, { name: firstName })}</h1>
          <p className="tbk-hero-sub">{tt("tbk.checkHemat", { service: tab === "car" ? "T-Car" : "T-Bike" })}</p>
        </div>
        <div className="tbk-hero-campaign" aria-hidden="true">
          <svg className="tbk-hero-art" viewBox="0 0 220 140">
            {night
              ? <><circle cx="192" cy="24" r="14" fill="#fde68a" /><circle cx="185" cy="19" r="12" fill="#1e3a8a" /></>
              : <><circle cx="192" cy="24" r="16" fill="#fbbf24" /><circle cx="192" cy="24" r="22" fill="rgba(251,191,36,.28)" /></>}
            <ellipse cx="52" cy="26" rx="24" ry="8" fill="rgba(255,255,255,.75)" />
            <ellipse cx="72" cy="20" rx="16" ry="7" fill="rgba(255,255,255,.9)" />
            <g fill="rgba(18,39,94,.38)">
              <rect x="118" y="46" width="18" height="58" rx="2" />
              <rect x="140" y="34" width="22" height="70" rx="2" />
              <rect x="166" y="52" width="16" height="52" rx="2" />
              <rect x="186" y="42" width="20" height="62" rx="2" />
            </g>
            <g fill="#fde68a">
              <rect x="145" y="42" width="4" height="5" /><rect x="154" y="42" width="4" height="5" />
              <rect x="145" y="54" width="4" height="5" /><rect x="123" y="54" width="4" height="5" />
              <rect x="191" y="52" width="4" height="5" /><rect x="200" y="64" width="4" height="5" />
            </g>
            <path d="M0 112 Q70 94 140 106 T220 102 V140 H0 Z" fill="rgba(255,255,255,.20)" />
            <path d="M0 124 Q80 108 220 118" fill="none" stroke="rgba(255,255,255,.65)" strokeWidth="3" strokeDasharray="12 9" strokeLinecap="round" />
            {tab === "car" ? (
              <g>
                <path d="M34 104c2-16 12-24 30-26l14-16c3-4 8-6 13-6h34c6 0 10 2 14 6l16 16c16 2 26 10 28 26l1 8H33Z" fill="#ffffff" />
                <path d="M84 64h36l13 14H72Z" fill="#7dd3fc" />
                <path d="M104 64v14" stroke="#ffffff" strokeWidth="4" />
                <rect x="40" y="88" width="18" height="7" rx="3.5" fill="#fbbf24" />
                <rect x="160" y="88" width="18" height="7" rx="3.5" fill="#fbbf24" />
                <circle cx="66" cy="112" r="13" fill="#10203f" /><circle cx="66" cy="112" r="6" fill="#e2e8f0" />
                <circle cx="152" cy="112" r="13" fill="#10203f" /><circle cx="152" cy="112" r="6" fill="#e2e8f0" />
              </g>
            ) : (
              <g>
                <circle cx="58" cy="110" r="17" fill="none" stroke="#10203f" strokeWidth="7" />
                <circle cx="162" cy="110" r="17" fill="none" stroke="#10203f" strokeWidth="7" />
                <path d="M58 110h42l18-34h26l18 34" fill="none" stroke="#ffffff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M100 110 84 76h-14" fill="none" stroke="#fbbf24" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="104" cy="34" r="13" fill="#fbbf24" />
                <path d="M92 34a12 12 0 0 1 24 0Z" fill="#ffffff" />
                <path d="M102 47l-12 28 26 12 10 23" fill="none" stroke="#ffffff" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M104 56l30 12 12 8" fill="none" stroke="#ffffff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            )}
          </svg>
          <p className="tbk-campaign-text">
            <span>{tt("tbk.campaign")}</span>
            <strong>{tab === "car" ? "t-car" : "t-bike"}</strong>
            <span>{tt("tbk.campaignSub")}</span>
          </p>
        </div>
      </header>

      <button type="button" className="tbk-home-voucher" onClick={onVoucher}>
        <span className="tbk-home-voucher-icon"><Icon name="ticket" size={22} /></span>
        <span className="tbk-home-voucher-body">
          <strong>{lang === "en" ? promo.title_en : promo.title}</strong>
          <small>{lang === "en" ? promo.serviceLabel_en : promo.serviceLabel} · {tt("tbk.voucherMin", { min: formatRupiah(promo.minOrder) })}</small>
        </span>
        <Icon name="chevron" size={18} />
      </button>

      <main className="tbk-main-card">
        <div className="tbk-home-map" onClick={onSetPickup} role="button" tabIndex={0} aria-label={tt("tbk.setPickup")}>
          <div className="tbk-home-map-inner">
            <TomTomMap
              pickup={pickup ? { lat: pickup.lat, lon: pickup.lng, label: pickup.label } : null}
              dest={null} route={null} height={132} dark={dark} hideControls oneFingerPan
              accuracyCircle={pickup?.mine && pickup.accuracy ? { lat: pickup.lat, lon: pickup.lng, radiusM: pickup.accuracy } : null}
            />
          </div>
          <span className="tbk-home-map-label">
            <Icon name="pin" size={15} />
            <span>{mapLabel}</span>
          </span>
        </div>

        <button type="button" className="tbk-search-pill" onClick={onSearch}>
          <Icon name="search" size={20} />
          <span>{tt("tbk.searchDest")}</span>
        </button>

        <div className="tbk-save-chips">
          <button type="button" onClick={() => onSaveChip("Rumah")}>
            <Icon name="home" size={17} /> {homePlace ? tt("tbk.savedHome") : tt("tbk.saveHome")}
          </button>
          <button type="button" onClick={() => onSaveChip("Kantor")}>
            <Icon name="briefcase" size={17} /> {officePlace ? tt("tbk.savedOffice") : tt("tbk.saveOffice")}
          </button>
        </div>

        <section className="tbk-recent">
          <h2>{tt("tbk.recentTitle")}</h2>
          {recentPlaces.length === 0 ? (
            <p className="tbk-recent-empty">{tt("tbk.recentEmpty")}</p>
          ) : recentPlaces.slice(0, 5).map((p, i) => (
            <button type="button" key={`${p.address}-${i}`} className="tbk-recent-row" onClick={() => onPickRecent(p)}>
              <span className="tbk-recent-icon"><Icon name="clock" size={18} /></span>
              <span className="tbk-recent-body">
                <strong>{(p.label || p.address).split(",")[0]}</strong>
                <small>{p.address}</small>
              </span>
            </button>
          ))}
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
        setResults(r || []);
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
        <button type="button" className="tbk-chip-back" onClick={onBack} aria-label={tt("tbk.back")}><Icon name="back" size={20} /></button>
        <div className="tbk-search-input">
          <Icon name="search" size={19} />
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
          <span className="tbk-recent-icon"><Icon name="pin" size={18} /></span>
          <strong>{tt("tbk.useMap")}</strong>
          <Icon name="chevron" size={17} />
        </button>
      )}
      <div className="tbk-search-list">
        {searching && <p className="tbk-search-note">{tt("tbk.searching")}</p>}
        {!searching && searched && results.length === 0 && <p className="tbk-search-note">{tt("tbk.noResults")}</p>}
        {results.map((r, i) => (
          <button type="button" key={`${r.lat}-${r.lon}-${i}`} className="tbk-recent-row"
            onClick={() => onSelect({ address: r.label, label: r.short || r.label, lat: r.lat, lng: r.lon })}>
            <span className="tbk-recent-icon"><Icon name="pin" size={18} /></span>
            <span className="tbk-recent-body">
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
              <button type="button" key={`s-${i}`} className="tbk-recent-row" onClick={() => onSelect(p)}>
                <span className="tbk-recent-icon"><Icon name={p.category === "Kantor" ? "briefcase" : "home"} size={18} /></span>
                <span className="tbk-recent-body"><strong>{p.name || p.label}</strong><small>{p.address}</small></span>
                <span className="tbk-search-dist">{distLabel(p)}</span>
              </button>
            ))}
            {recentPlaces.length > 0 && <h3 className="tbk-search-sec">{tt("tbk.recentTitle")}</h3>}
            {recentPlaces.slice(0, 5).map((p, i) => (
              <button type="button" key={`r-${i}`} className="tbk-recent-row" onClick={() => onSelect(p)}>
                <span className="tbk-recent-icon"><Icon name="clock" size={18} /></span>
                <span className="tbk-recent-body"><strong>{(p.label || p.address).split(",")[0]}</strong><small>{p.address}</small></span>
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
function SetPickupScreen({ tt, dark, pickup, pickupLocating, onBack, onConfirm }) {
  const [center, setCenter] = useState(pickup ? { lat: pickup.lat, lng: pickup.lng } : null);
  const [label, setLabel] = useState(pickup?.label || pickup?.address || "");
  const [address, setAddress] = useState(pickup?.address || "");
  const [focusNonce, setFocusNonce] = useState(() => Date.now());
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
    setFocusNonce(Date.now());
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
          focusPoint={center ? { lat: center.lat, lon: center.lng, nonce: focusNonce } : null}
          accuracyCircle={pickup?.mine && pickup.accuracy ? { lat: pickup.lat, lon: pickup.lng, radiusM: pickup.accuracy } : null}
          onMoveEnd={onMoveEnd}
        />
      </div>
      <div className="tbk-center-pin" aria-hidden="true">
        <span className="tbk-center-pin-dot"><Icon name="nav" size={17} /></span>
        <span className="tbk-center-pin-stem" />
      </div>
      <button type="button" className="tbk-chip-back tbk-setpickup-back" onClick={onBack} aria-label={tt("tbk.back")}>
        <Icon name="back" size={20} />
      </button>
      <div className="tbk-setpickup-sheet">
        <h2>{tt("tbk.setPickup")}</h2>
        <div className="tbk-setpickup-card">
          <span className="tbk-dot-green" />
          <span className="tbk-setpickup-body">
            <strong>{shownLabel || (pickupLocating && !center ? tt("tbk.locating") : tt("tbk.myLocation"))}</strong>
            <small>{address && address !== shownLabel ? address : shownLabel || tt("tbk.myLocation")}</small>
          </span>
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
    onBack, onEditPickup, onEditDest, onAddStop, onRemoveStop, onSplit, onTarget,
    onPayment, onVoucher, onSchedule, onRetry, onSubmit, onViewActivity,
  } = props;

  const sheetRef = useRef(null);
  const topRef = useRef(null);
  const card1Ref = useRef(null);
  const card2Ref = useRef(null);
  const tabsRef = useRef(null);
  const tariffRef = useRef(null);
  const chipsRef = useRef(null);
  const sheetTopRef = useRef(190);
  const measuredRef = useRef(null);
  const [midVisibleH, setMidVisibleH] = useState(330);
  const [sheetTop, setSheetTop] = useState(190);
  const [footerH, setFooterH] = useState(142);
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

  const detents = useCallback(() => {
    const sheet = sheetRef.current;
    if (!sheet) return { full: 0, mid: 200, peek: 380 };
    const H = sheet.offsetHeight;
    // Selama skeleton ganti tab kartu tidak ada di DOM: pakai
    // ukuran terakhir yang valid supaya sheet tidak melompat.
    if (card1Ref.current && card2Ref.current) {
      measuredRef.current = {
        headH: card1Ref.current.offsetTop,
        card1H: card1Ref.current.offsetHeight,
        card2H: card2Ref.current.offsetHeight,
        contentH: tariffRef.current
          ? tariffRef.current.offsetTop + tariffRef.current.offsetHeight
          : null,
      };
    }
    const m = measuredRef.current;
    const card1H = card1Ref.current?.offsetHeight || m?.card1H || 150;
    const card2H = card2Ref.current?.offsetHeight || m?.card2H || 76;
    // offsetTop kartu pertama = tinggi nyata handle+tab+margin di
    // atasnya, jadi CEPAT+HEMAT utuh di posisi tengah (pratinjau).
    const headH = card1Ref.current?.offsetTop
      ?? m?.headH ?? (16 + (tabsRef.current?.offsetHeight || 52));
    const peekVisible = headH + card1H * 0.62;
    // Ruang nyata antara bawah kartu alamat dan atas footer.
    // Di Safari toolbar membuat ruang ini pendek: posisi tengah
    // dibatasi ruang itu supaya CEPAT+HEMAT utuh di atas footer
    // (bukan tertutup footer) dan tepi sheet tidak naik menimpa
    // kartu alamat.
    const vh = sheetTopRef.current + H;
    const avail = Math.max(180, vh - footerH - sheetTopRef.current - 54);
    const midVisible = Math.min(headH + card1H + 12 + card2H * 0.45, avail);
    // Posisi atas = tinggi isi nyata (tab+kartu+keterangan tarif
    // menempel di atas footer), bukan setinggi layar: tidak ada
    // ruang putih kosong dan peta tetap terlihat di atas sheet.
    const contentH = tariffRef.current
      ? tariffRef.current.offsetTop + tariffRef.current.offsetHeight
      : m?.contentH || headH + card1H + 12 + card2H + 52;
    // Sheet meluncur di belakang footer: yang terlihat di atas
    // footer = (H - footerH) - translateY.
    const aboveFooter = Math.max(0, H - footerH);
    const fullVisible = Math.min(contentH, Math.max(avail + 54, headH + card1H));
    const full = Math.max(0, aboveFooter - fullVisible);
    const mid = Math.max(full, aboveFooter - midVisible);
    const peek = Math.max(mid, aboveFooter - peekVisible);
    return { full, mid, peek, midVisible };
  }, [footerH]);

  const applyPos = useCallback((y, animate) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    posRef.current = y;
    sheet.style.transition = animate ? "transform .22s cubic-bezier(.22,1,.36,1)" : "none";
    sheet.style.transform = `translate3d(0, ${y}px, 0)`;
    // Chip kembali/Ganti tipe trip/target berhenti di atas sheet:
    // memudar + tidak bisa diklik saat tepi sheet naik melewatinya,
    // supaya tidak menimpa label tab dan tidak mencuri seretan.
    const chips = chipsRef.current;
    if (chips) {
      const edge = sheetTopRef.current + y;
      const hidden = edge < sheetTopRef.current + 60;
      chips.style.opacity = hidden ? "0" : "1";
      chips.style.pointerEvents = hidden ? "none" : "auto";
    }
  }, []);

  useEffect(() => {
    const d = detents();
    if (d.midVisible) setMidVisibleH(Math.round(d.midVisible));
  }, [detents, tab, tabSkeleton, sheetTop]);

  // Posisi awal tengah + sesuaikan saat tab/ukuran berubah (hanya
  // saat menetap, tidak di tengah seretan).
  useEffect(() => {
    if (gestureRef.current?.active) return;
    const d = detents();
    applyPos(d[detentRef.current] ?? d.mid, false);
  }, [detents, sheetTop, tab, tabSkeleton, applyPos]);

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
        g.axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x"; // kunci sumbu 10px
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
      }
    }
    function onEnd() {
      const g = gestureRef.current;
      if (!g?.active) return;
      gestureRef.current = null;
      if (g.moved) {
        // Seretan tidak bocor jadi klik (terutama chip kembali).
        const suppress = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
        sheet.addEventListener("click", suppress, { capture: true, once: true });
        setTimeout(() => sheet.removeEventListener("click", suppress, { capture: true }), 350);
      }
      if (g.axis === "x") {
        if ((g.dx || 0) < -60 && tab === "bike") onSwitchTab("car");
        else if ((g.dx || 0) > 60 && tab === "car") onSwitchTab("bike");
        return;
      }
      if (g.axis !== "y") return;
      const d = g.detents || detents();
      const y = posRef.current ?? d.mid;
      let target = "mid";
      if (g.velocity < -0.45) target = y > d.mid ? "mid" : "full";
      else if (g.velocity > 0.45) target = y < d.mid ? "mid" : "peek";
      else {
        target = ["full", "mid", "peek"].reduce((best, k) =>
          Math.abs(d[k] - y) < Math.abs(d[best] - y) ? k : best, "mid");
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
    if (quotesState === "loading" || routeState === "loading") {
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
    ? scheduledAt.toLocaleString(lang === "en" ? "en-GB" : "id-ID", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";

  return (
    <div className="tbk-service">
      <div className="tbk-map-full">
        <TomTomMap
          pickup={pickup ? { lat: pickup.lat, lon: pickup.lng, label: pickup.label } : null}
          dest={destination ? { lat: destination.lat, lon: destination.lng, label: destination.label } : null}
          route={route?.geometry || null}
          height="100%" dark={dark} hideControls oneFingerPan preserveCamera
          cameraKey={route ? `${route.distanceKm}` : "none"}
          fitPadding={(() => {
            // Padding lama (atas kartu alamat + bawah sheet tengah)
            // jumlahnya melebihi tinggi layar Safari -> fitBounds
            // zoom sejawa. Batasi jumlah padding vertikal supaya
            // rute mengisi area peta yang terlihat.
            const vh = typeof window !== "undefined" ? window.innerHeight : 800;
            let top = sheetTop + 58;
            let bottom = footerH + Math.min(midVisibleH, 210) + 14;
            const maxPad = Math.max(220, vh - 240);
            if (top + bottom > maxPad) {
              const scale = maxPad / (top + bottom);
              top = Math.round(top * scale);
              bottom = Math.round(bottom * scale);
            }
            return { top, bottom, left: 38, right: 38 };
          })()}
          accuracyCircle={pickup?.mine && pickup.accuracy ? { lat: pickup.lat, lon: pickup.lng, radiusM: pickup.accuracy } : null}
          focusPoint={focusPoint}
          refitNonce={refitNonce || null}
        />
      </div>
      <div className="tbk-map-dim" aria-hidden="true" />

      <div className="tbk-topblock" ref={topRef}>
        <div className={`tbk-addr-card${stops.length < MAX_STOPS ? " has-add" : ""}`}>
          <button type="button" className="tbk-addr-row" onClick={onEditPickup}>
            <span className="tbk-dot-green" />
            <span className="tbk-addr-text">{pickup?.label || pickup?.address || tt("tbk.myLocation")}</span>
          </button>
          {stops.map((s, i) => (
            <div key={i} className="tbk-addr-row tbk-addr-row--stop">
              <span className="tbk-dot-stop" />
              <span className="tbk-addr-text">{s.label || s.address}</span>
              <button type="button" className="tbk-addr-remove" onClick={() => onRemoveStop(i)} aria-label={tt("tbk.close")}>
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
          <button type="button" className="tbk-addr-row" onClick={onEditDest}>
            <span className="tbk-pin-blue"><Icon name="pin" size={13} /></span>
            <span className="tbk-addr-text">{destination?.label || destination?.address || ""}</span>
          </button>
          {stops.length < MAX_STOPS && (
            <button type="button" className="tbk-add-pill" onClick={onAddStop}>
              <Icon name="plus" size={14} /> {tt("tbk.addStop")}
            </button>
          )}
        </div>
        {tab === "car" && (
          <button type="button" className="tbk-split-banner" onClick={onSplit}>
            <Icon name="scissors" size={18} />
            <span>{tt("tbk.splitBanner")}</span>
            <Icon name="chevron" size={17} />
          </button>
        )}
      </div>

      <div className="tbk-map-chips" ref={chipsRef} style={{ top: sheetTop + 8 }}>
        <button type="button" className="tbk-chip-back" onClick={onBack} aria-label={tt("tbk.back")}><Icon name="back" size={20} /></button>
        <button type="button" className="tbk-trip-chip" onClick={() => onSwitchTab(tab === "bike" ? "car" : "bike")}>
          {tt("tbk.changeTrip")}
        </button>
        <button type="button" className="tbk-chip-back tbk-target-chip" onClick={onTarget} aria-label={tt("tbk.target")}>
          <Icon name="target" size={20} />
        </button>
      </div>

      <section
        className="tbk-services-sheet" ref={sheetRef}
        style={{ top: sheetTop, paddingBottom: footerH + 10 }} aria-label={tab === "bike" ? "T-Bike" : "T-Car"}
      >
        <div className="tbk-handle" />
        <div className="tbk-tabs" ref={tabsRef} role="tablist">
          <button type="button" role="tab" aria-selected={tab === "bike"}
            className={tab === "bike" ? "on" : ""} onClick={() => onSwitchTab("bike")}>
            <Icon name="bike" size={19} /> {tt("tbk.tabBike")}
          </button>
          <button type="button" role="tab" aria-selected={tab === "car"}
            className={tab === "car" ? "on" : ""} onClick={() => onSwitchTab("car")}>
            <Icon name="car" size={19} /> {tt("tbk.tabCar")}
          </button>
        </div>

        {routeState === "error" && (
          <div className="tbk-route-error">
            <p>{tt("tbk.routeFailed")}</p>
            <button type="button" onClick={onRetry}>{tt("tbk.retry")}</button>
          </div>
        )}
        {tooFar && <div className="tbk-route-error"><p>{tt("tbk.tooFar")}</p></div>}

        {tabSkeleton ? (
          <div className="tbk-skeleton" aria-hidden="true">
            <div className="tbk-skel-card" /><div className="tbk-skel-card tbk-skel-card--small" />
          </div>
        ) : (
          <>
            <div className="tbk-svc-card" ref={card1Ref}>
              <div className="tbk-svc-head">
                <span className="tbk-svc-vehicle"><Icon name={tab === "bike" ? "bike" : "car"} size={30} /></span>
                <span className="tbk-svc-name">{tab === "bike" ? tt("tbk.bikeName") : tt("tbk.carName")}</span>
                {eta && <span className="tbk-svc-eta">{eta}</span>}
              </div>
              {[{ svc: cepat, label: tt("tbk.cepat"), desc: tt(tab === "bike" ? "tbk.cepatDescBike" : "tbk.cepatDescCar") },
                { svc: hemat, label: tt("tbk.hemat"), desc: tt(tab === "bike" ? "tbk.hematDescBike" : "tbk.hematDescCar") }].map(({ svc, label, desc }) => (
                <button
                  key={svc.id} type="button"
                  className={`tbk-tier-row${selectedService === svc.id ? " on" : ""}`}
                  onClick={() => onSelectService(svc.id)}
                  aria-pressed={selectedService === svc.id}
                >
                  <span className="tbk-radio" aria-hidden="true" />
                  <span className="tbk-tier-body">
                    <strong>{label}</strong>
                    <small>{desc}</small>
                  </span>
                  {priceRow(svc)}
                </button>
              ))}
            </div>

            <button
              type="button" ref={card2Ref}
              className={`tbk-svc-card tbk-svc-card--second${selectedService === second.id ? " on" : ""}`}
              onClick={() => onSelectService(second.id)}
              aria-pressed={selectedService === second.id}
            >
              <span className="tbk-svc-vehicle"><Icon name={tab === "bike" ? "bike" : "car"} size={28} /></span>
              <span className="tbk-tier-body">
                <strong>{tab === "bike" ? tt("tbk.comfort") : tt("tbk.xl")}</strong>
                <small>{tab === "bike" ? tt("tbk.comfortDesc") : tt("tbk.xlDesc")}</small>
              </span>
              {priceRow(second)}
            </button>
          </>
        )}
        <p className="tbk-tariff-note" ref={tariffRef}>{tt("tbk.tariffNote")}</p>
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
        {scheduledAt && (
          <button type="button" className="tbk-scheduled-chip" onClick={onSchedule}>
            <Icon name="calendar" size={15} /> {tt("tbk.scheduledChip", { when: scheduledLabel })}
          </button>
        )}
        <div className="tbk-footer-row">
          <button type="button" className="tbk-pay-cell" onClick={onPayment}>
            <Icon name={displayMethod === "Saldo" ? "wallet" : displayMethod === "QRIS" ? "qr" : "cash"} size={20} />
            <span>{displayMethod === "Saldo" ? tt("tbk.paySaldo") : displayMethod === "QRIS" ? tt("tbk.payQris") : tt("tbk.payTunai")}</span>
            <Icon name="chevron" size={15} />
          </button>
          <button type="button" className={`tbk-voucher-pill${promoApplied ? " on" : ""}`} onClick={onVoucher}>
            <Icon name="ticket" size={17} />
            <span>{voucherPillLabel}</span>
          </button>
        </div>
        <div className="tbk-order-row">
          <button type="button" className="tbk-cta tbk-order-btn" disabled={orderDisabled} onClick={onSubmit}>
            <span>
              {tt(scheduledAt ? "tbk.orderScheduled" : "tbk.order", { service: tab === "bike" ? "T-Bike" : "T-Car" })}
              {total != null ? ` · ${formatRupiah(total)}` : ""}
            </span>
            {pointsEarn > 0 && total != null && (
              <small>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/tinulung-poin.png" alt="" width={16} height={16} />
                {tt("tbk.pointsEarn", { points: pointsEarn })}
              </small>
            )}
          </button>
          {tab === "car" && (
            <button
              type="button" className={`tbk-calendar-btn${scheduledAt ? " on" : ""}`}
              onClick={onSchedule} aria-label={tt("tbk.scheduleTitle")}
            >
              <Icon name="calendar" size={22} />
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

// ---------- Halaman Voucher layar penuh ----------
function VoucherPage({ tt, lang, tab, selectedService, entries, promoId, checking, onBack, onUse, onRemove }) {
  const available = entries.filter((e) => e.eligible);
  const other = entries.filter((e) => !e.eligible && !e.applies);
  const unavailable = entries.filter((e) => !e.eligible && e.applies);
  const serviceLabel = `${tab === "bike" ? "T-Bike" : "T-Car"} ${selectedService.endsWith("hemat") || selectedService === "car_hemat" ? tt("tbk.hemat") : tt("tbk.cepat")}`;

  const Card = ({ entry }) => {
    const { promo, eligible, discount: d, reason } = entry;
    const used = promoId === promo.id;
    return (
      <div className={`tbk-voucher-card${eligible ? "" : " off"}`}>
        <span className="tbk-voucher-icon"><Icon name="ticket" size={24} /></span>
        <span className="tbk-voucher-body">
          <strong>{lang === "en" ? promo.title_en || promo.title : promo.title}</strong>
          <small>{lang === "en" ? promo.serviceLabel_en || promo.serviceLabel : promo.serviceLabel} · {tt("tbk.voucherMin", { min: formatRupiah(promo.minOrder) })}</small>
          {!eligible && reason ? <small className="tbk-voucher-reason">{reason}</small> : null}
          {used && <span className="tbk-voucher-chip">{serviceLabel} | {tt("tbk.selected")}</span>}
        </span>
        {used ? (
          <button type="button" className="tbk-voucher-btn tbk-voucher-btn--ghost" onClick={onRemove}>{tt("tbk.voucherRemove")}</button>
        ) : (
          <button type="button" className="tbk-voucher-btn" disabled={!eligible && !entry.applies} onClick={() => onUse(promo)}>
            {tt("tbk.voucherUse")}{eligible && d ? ` · -${formatRupiah(d)}` : ""}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="tbk-voucher-page">
      <header className="tbk-voucher-head">
        <button type="button" className="tbk-chip-back tbk-chip-back--onhero" onClick={onBack} aria-label={tt("tbk.back")}>
          <Icon name="back" size={20} />
        </button>
        <h2>{tt("tbk.voucherTitle")}</h2>
      </header>
      <div className="tbk-voucher-body-wrap">
        <label className="tbk-promo-code">
          <Icon name="ticket" size={18} />
          <input disabled placeholder={tt("tbk.promoCode")} aria-label={tt("tbk.promoCode")} />
          <span>{tt("tbk.promoCodeHint")}</span>
        </label>
        {checking && <p className="tbk-search-note">{tt("tbk.voucherChecking")}</p>}
        {available.length > 0 && (
          <><h3 className="tbk-search-sec">{tt("tbk.voucherAvailable")}</h3>{available.map((e) => <Card key={e.promo.id} entry={e} />)}</>
        )}
        {other.length > 0 && (
          <><h3 className="tbk-search-sec">{tt("tbk.voucherOther")}</h3>{other.map((e) => <Card key={e.promo.id} entry={e} />)}</>
        )}
        {unavailable.length > 0 && (
          <><h3 className="tbk-search-sec">{tt("tbk.voucherUnavailableSec")}</h3>{unavailable.map((e) => <Card key={e.promo.id} entry={e} />)}</>
        )}
      </div>
    </div>
  );
}

// ---------- Sheet metode pembayaran ----------
function PaymentSheet({ tt, paymentMethod, primaryPayment, walletBalance, pointsBalance, saldoInsufficient, onClose, onSelect, onMakePrimary, onTopUp }) {
  const [revealed, setRevealed] = useState(null);
  const touchRef = useRef(null);

  const rows = [
    {
      id: "Saldo", icon: "wallet", label: tt("tbk.paySaldo"),
      hint: saldoInsufficient ? tt("tbk.saldoInsufficient")
        : walletBalance != null ? tt("tbk.saldoHint", { balance: formatRupiah(walletBalance) })
        : tt("tbk.saldoUnknown"),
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
        <div className="tbk-handle" />
        <h2>{tt("tbk.payTitle")}</h2>
        {pointsBalance != null && (
          <div className="tbk-pay-row tbk-pay-row--points">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/tinulung-poin.png" alt="" width={26} height={26} />
            <span className="tbk-pay-body">
              <strong>{tt("tbk.pointsBalance", { points: pointsBalance.toLocaleString("id-ID") })}</strong>
              <small>{tt("tbk.pointsAuto")}</small>
            </span>
          </div>
        )}
        {rows.map((row) => (
          <div key={row.id} className="tbk-pay-swipe">
            {revealed === row.id && !row.disabled && primaryPayment !== row.id && (
              <button type="button" className="tbk-pay-primary-action" onClick={() => onMakePrimary(row.id)}>
                {tt("tbk.makePrimary")}
              </button>
            )}
            <div
              className={`tbk-pay-row${paymentMethod === row.id ? " on" : ""}${row.disabled ? " off" : ""}${revealed === row.id ? " revealed" : ""}`}
              onTouchStart={(e) => rowTouchStart(row.id, e)}
              onTouchEnd={(e) => rowTouchEnd(row.id, e)}
            >
              <button
                type="button" className="tbk-pay-main" disabled={row.disabled}
                onClick={() => { if (revealed === row.id) setRevealed(null); else onSelect(row.id); }}
              >
                <span className="tbk-pay-icon"><Icon name={row.icon} size={21} /></span>
                <span className="tbk-pay-body">
                  <strong>
                    {row.label}
                    {primaryPayment === row.id && <span className="tbk-primary-badge">{tt("tbk.primary")}</span>}
                  </strong>
                  <small>{row.hint}</small>
                </span>
                <span className="tbk-radio" aria-hidden="true" />
              </button>
              {row.action && (
                <button type="button" className="tbk-topup-btn" onClick={row.action}>{row.actionLabel}</button>
              )}
            </div>
          </div>
        ))}
        <div className="tbk-pay-row off">
          <span className="tbk-pay-icon"><Icon name="plus" size={20} /></span>
          <span className="tbk-pay-body">
            <strong>{tt("tbk.addMethod")}</strong>
            <small>{tt("tbk.addMethodHint")}</small>
          </span>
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

  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    return { offset: i, label: d.toLocaleDateString(lang === "en" ? "en-GB" : "id-ID", { weekday: "short", day: "numeric", month: "short" }) };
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
              <Icon name="calendar" size={16} /> {tt("tbk.pickDate")}
            </button>
          </div>
          {pickOpen && (
            <div className="tbk-schedule-dates">
              {dates.map((d) => (
                <button key={d.offset} type="button" className={dayOffset === d.offset ? "on" : ""}
                  onClick={() => { setDayOffset(d.offset); setPickOpen(false); }}>{d.label}</button>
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
          {initial && (
            <button type="button" className="tbk-schedule-remove" onClick={onRemove}>{tt("tbk.removeSchedule")}</button>
          )}
          <div className="tbk-schedule-actions">
            <button type="button" className="tbk-sheet-btn tbk-sheet-btn--ghost" onClick={onClose}>{tt("tbk.cancel")}</button>
            <button type="button" className="tbk-sheet-btn" disabled={!valid} onClick={() => valid && onSet(chosen)}>
              {tt("tbk.setSchedule")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
