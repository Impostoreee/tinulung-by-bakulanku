"use client";
// Detail pengiriman T-Delivere (Paket B, 11 Des 2026) — 100%
// pratinjau rebuild monokrom: header polos tipis 68px,
// kartu pengirim/penerima + tukar, Kirim sekaligus, Ukuran & berat,
// Kode terima paket, kartu peta rute asli, bar bawah layanan +
// Lanjut, sheet layanan 9 varian yang bisa digeser sentuh.
// TANPA menu bawah. Monokrom hitam/abu/putih (pin tujuan tinta,
// bukan oranye/merah),
// ikon SVG (tanpa emoji), judul rata kiri, tema terang+malam lewat
// variabel tema yang ada, target sentuh >= 44px, kolom maks 560px.
// CSS: app/ui-tdelivere-detail.css (prefix tdvd-, koordinator
// mengimpornya di app/layout.jsx). Teks: app/lib/i18n/
// tdelivere-detail.js (tdvdetail.*, dibaca langsung sampai
// koordinator mendaftarkannya di app/lib/i18n/index.js).
//
// KONTRAK PROPS (koordinator merangkai):
//   lang "id"|"en", user {name, phone} asli,
//   pickup/destination/stops[] {address, lat, lng},
//   route {distanceKm, durationMin, geometry:[[lat,lng]]} | null,
//   quotes {[serviceId]: totalRupiahTermasukJasa} | {},
//   quotesState "loading"|"ok"|"error",
//   selectedService id|null, onSelectService(id),
//   size {tier:"kecil"|"sedang"|"besar", weightKg:number|null}|null,
//   onSizeChange(size), recipient {name, phone, note},
//   onRecipientChange(r), codeEnabled bool, onCodeToggle(v),
//   voucherInfo {label, sub}|null, onOpenVoucher, onBack,
//   onAddStop, onEditPickup, onEditDestination, onContinue,
//   autoOpenSheet bool (sheet layanan langsung terbuka saat mount).
// Prop tambahan (dilaporkan ke koordinator):
//   onSwap()        — tombol tukar pengirim<->penerima; tombol
//                     disembunyikan bila prop tidak diberikan.
//   onRetryQuotes() — tombol Coba lagi saat quotesState "error".
//   routeState      — "loading"|"ok"|"error" untuk keadaan rute
//                     saat route null (default: "loading").
//   onRetryRoute()  — tombol Coba lagi saat routeState "error".
// Data asli saja: harga hanya dari quotes, jarak/durasi hanya dari
// route; tanpa harga per km, tanpa komisi driver.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TomTomMap from "./TomTomMap";
import { useTheme } from "./ThemeProvider";
import { rupiah } from "../lib/services-public";
import { TDV_SERVICES } from "../lib/tdelivere-client";
import { calculateDiscount, promoAppliesToService, promoMeetsMinOrder } from "../lib/promos";
import { tdelivereDetailDict } from "../lib/i18n/tdelivere-detail";

// 9 varian T-Delivere (id layanan asli, urutan pratinjau).
// maxWeightKg: dhemat 5, dmotor 20, dmobil 100 (pratinjau), layanan
// besar sesuai katalog publik. maxDistanceKm: dhemat 15,
// dmotor/dmobil 300, layanan besar 500.
// Kapasitas/jarak dari TDV_SERVICES (satu-satunya sumber, sama
// dengan yang ditegakkan eligibleServices klien) — sheet layanan
// dan sheet Ukuran tidak bisa lagi bertentangan.
const VARIANT_META = [
  { id: "dhemat", nameKey: "tdvdetail.svcDhemat", icon: "motor", sameDay: true },
  { id: "dmotor", nameKey: "tdvdetail.svcDmotor", icon: "motor" },
  { id: "dmobil", nameKey: "tdvdetail.svcDmobil", icon: "car" },
  { id: "dpickup", nameKey: "tdvdetail.svcDpickup", icon: "pickup" },
  { id: "dbox", nameKey: "tdvdetail.svcDbox", icon: "boxTruck" },
  { id: "dvan", nameKey: "tdvdetail.svcDvan", icon: "van" },
  { id: "dcde", nameKey: "tdvdetail.svcDcde", icon: "truck" },
  { id: "dcdd", nameKey: "tdvdetail.svcDcdd", icon: "truck6" },
  { id: "dfuso", nameKey: "tdvdetail.svcDfuso", icon: "fuso" },
];
const VARIANTS = VARIANT_META.map((v) => {
  const svc = TDV_SERVICES.find((x) => x.id === v.id);
  return { ...v, maxWeightKg: svc.maxWeightKg, maxDistanceKm: svc.maxDistanceKm };
});

const TIERS = [
  { id: "kecil", maxKg: 5, nameKey: "tdvdetail.tierKecil", descKey: "tdvdetail.tierKecilDesc", frequentKey: "tdvdetail.frequentKecil", ranges: [[0, 1], [1, 3], [3, 5]] },
  { id: "sedang", maxKg: 20, nameKey: "tdvdetail.tierSedang", descKey: "tdvdetail.tierSedangDesc", frequentKey: "tdvdetail.frequentSedang", ranges: [[5, 10], [10, 15], [15, 20]] },
  { id: "besar", maxKg: 100, nameKey: "tdvdetail.tierBesar", descKey: "tdvdetail.tierBesarDesc", frequentKey: "tdvdetail.frequentBesar", ranges: [[20, 50], [50, 100]] },
];

// Kirim sekaligus: maks. 5 tujuan total (tujuan utama + tambahan).
const MAX_DESTINATIONS = 5;

// Ikon SVG garis (currentColor), bukan emoji.
const ICON_PATHS = {
  back: <path d="m15 18-6-6 6-6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  close: (
    <>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </>
  ),
  check: <path d="M20 6 9 17l-5-5" />,
  arrowUp: (
    <>
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </>
  ),
  arrowDown: (
    <>
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </>
  ),
  swap: (
    <>
      <path d="M7 4v13" />
      <path d="m3.5 7.5 3.5-3.5 3.5 3.5" />
      <path d="M17 20V7" />
      <path d="m13.5 16.5 3.5 3.5 3.5-3.5" />
    </>
  ),
  pin: (
    <>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  box: (
    <>
      <path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" />
      <path d="M12 22V12" />
      <path d="m3.3 7 7.7 4.41a2 2 0 0 0 2 0L20.7 7" />
      <path d="m7.5 4.27 9 5.15" />
    </>
  ),
  shield: (
    <>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  ticket: (
    <>
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2" />
      <path d="M13 17v2" />
      <path d="M13 11v2" />
    </>
  ),
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  phone: (
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
  ),
  key: (
    <>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m11 12 9.5-9.5" />
      <path d="m15.5 7.5 3 3" />
    </>
  ),
  scale: (
    <>
      <path d="M6.5 6.5h11" />
      <path d="M12 3v3" />
      <path d="m6.5 6.5-2.5 6a3.5 3.5 0 0 0 5 0Z" />
      <path d="m17.5 6.5-2.5 6a3.5 3.5 0 0 0 5 0Z" />
      <path d="M12 6.5V21" />
      <path d="M8 21h8" />
    </>
  ),
  user: (
    <>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </>
  ),
  motor: (
    <>
      <circle cx="5.5" cy="17.5" r="3" />
      <circle cx="18.5" cy="17.5" r="3" />
      <path d="M8.5 17.5h7" />
      <path d="M15.5 17.5 13 9h-2.5" />
      <path d="M10.5 9 8 17.5" />
      <path d="M13 9l3.5 3h2" />
    </>
  ),
  car: (
    <>
      <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" />
      <circle cx="7" cy="17" r="2" />
      <path d="M9 17h6" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  // Pickup bak terbuka: kabin + bak rendah terbuka.
  pickup: (
    <>
      <path d="M2 17v-4h9l2.5-4H19a2 2 0 0 1 2 2v6h-2.5" />
      <path d="M2 17h3" />
      <path d="M9.5 17h5" />
      <circle cx="7" cy="17" r="2" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  // Small Box: box tertutup tinggi + kabin.
  boxTruck: (
    <>
      <path d="M2 17V5a1 1 0 0 1 1-1h10v13" />
      <path d="M13 10h4l3 3v4h-1.5" />
      <path d="M2 17h3" />
      <path d="M9.5 17h5" />
      <circle cx="7" cy="17" r="2" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  // Van tertutup: bodi menyatu miring di depan.
  van: (
    <>
      <path d="M2 17V6a2 2 0 0 1 2-2h9l6 6v7h-2.5" />
      <path d="M13 4v6h6" />
      <path d="M2 17h3" />
      <path d="M9.5 17h5" />
      <circle cx="7" cy="17" r="2" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  truck: (
    <>
      <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
      <path d="M15 18H9" />
      <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
      <circle cx="17" cy="18" r="2" />
      <circle cx="7" cy="18" r="2" />
    </>
  ),
  // CDD engkel ganda 6 roda: dua roda belakang.
  truck6: (
    <>
      <path d="M13 17V5a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v12h1.5" />
      <path d="M13 9h3.5L20 13v4h-1.5" />
      <path d="M8 17h1.5" />
      <path d="M13.5 17h1" />
      <circle cx="6" cy="17" r="2" />
      <circle cx="11.5" cy="17" r="2" />
      <circle cx="16.5" cy="17" r="2" />
    </>
  ),
  // Fuso: bak panjang + kabin tinggi.
  fuso: (
    <>
      <path d="M2 17V4h12v13" />
      <path d="M14 8h3l3 3.5V17h-1.5" />
      <path d="M2 17h2.5" />
      <path d="M8.5 17h6" />
      <circle cx="6.5" cy="17" r="2" />
      <circle cx="16.5" cy="17" r="2" />
    </>
  ),
};

function Icon({ name, size = 22, className = "" }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

// Samarkan nomor HP asli: +62 812••••7890. Kosong/tidak valid ->
// null (pemanggil menampilkan teks jujur, bukan nomor karangan).
function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 9) return null;
  const intl = digits.startsWith("62") ? digits : digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  const subscriber = intl.slice(2);
  if (subscriber.length < 7) return null;
  return `+62 ${subscriber.slice(0, 3)}••••${subscriber.slice(-4)}`;
}

function tierOfWeight(weightKg) {
  if (weightKg <= 5) return "kecil";
  if (weightKg <= 20) return "sedang";
  return "besar";
}

// Berat efektif untuk menyaring layanan: berat pasti bila ada,
// selain itu batas atas tier yang dipilih (konservatif & jujur).
function effectiveWeightKg(size) {
  if (!size) return null;
  if (Number.isFinite(size.weightKg) && size.weightKg > 0) return size.weightKg;
  const tier = TIERS.find((x) => x.id === size.tier);
  return tier ? tier.maxKg : null;
}

function validPoint(p) {
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
}

export default function TDelivereDetail({
  lang = "id",
  user = null,
  pickup = null,
  destination = null,
  stops = [],
  route = null,
  quotes = {},
  fares = {},
  appliedPromo = null,
  quotesState = "loading",
  selectedService = null,
  onSelectService,
  size = null,
  onSizeChange,
  recipient = null,
  onRecipientChange,
  codeEnabled = false,
  onCodeToggle,
  voucherInfo = null,
  onOpenVoucher,
  onBack,
  onAddStop,
  onEditPickup,
  onEditDestination,
  onContinue,
  autoOpenSheet = false,
  onAutoOpenSheetConsumed,
  onSwap,
  onRetryQuotes,
  routeState = null,
  onRetryRoute,
}) {
  const { theme } = useTheme();
  const locale = lang === "en" ? "en-US" : "id-ID";
  const tt = useCallback(
    (key, vars) => {
      let text = tdelivereDetailDict[lang]?.[key] ?? tdelivereDetailDict.id[key] ?? key;
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replaceAll(`{${name}}`, String(value));
        }
      }
      return text;
    },
    [lang],
  );
  const fmtKg = useCallback((kg) => new Intl.NumberFormat(locale).format(kg), [locale]);
  const fmtKm = useCallback(
    (km) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(km),
    [locale],
  );
  const formatDuration = useCallback(
    (min) => {
      const total = Math.max(1, Math.round(min));
      if (total < 60) return tt("tdvdetail.durationMin", { n: total });
      const h = Math.floor(total / 60);
      const m = total % 60;
      return m === 0
        ? tt("tdvdetail.durationHour", { h })
        : tt("tdvdetail.durationHourMin", { h, m });
    },
    [tt],
  );

  // Satu sheet terbuka pada satu waktu; autoOpenSheet hanya saat
  // mount. Menutup = unmount total (overlay tidak pernah tertinggal).
  const [openSheet, setOpenSheet] = useState(() =>
    autoOpenSheet && validPoint(pickup) && validPoint(destination) ? "service" : null,
  );
  const closeSheet = useCallback(() => setOpenSheet(null), []);
  useEffect(() => {
    // Sheet otomatis hanya untuk mount ini; kembali ke Detail
    // berikutnya tidak membuka lagi.
    onAutoOpenSheetConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!openSheet) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") closeSheet();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [openSheet, closeSheet]);

  const weightKg = effectiveWeightKg(size);
  const distanceKm = route && Number.isFinite(route.distanceKm) ? route.distanceKm : null;
  const durationMin = route && Number.isFinite(route.durationMin) ? route.durationMin : null;
  // Jam sampai dari durasi rute ASLI (sekarang + durationMin).
  // Waktu jemput tidak ditampilkan: tidak ada data jemput asli.
  const arrivalClock = durationMin !== null
    ? new Date(Date.now() + durationMin * 60000).toLocaleTimeString(
        lang === "en" ? "en-GB" : "id-ID",
        { hour: "2-digit", minute: "2-digit" },
      ).replace(":", ".")
    : null;

  // Kelayakan tiap varian: berat -> jarak -> ketersediaan harga.
  const evaluated = useMemo(
    () =>
      VARIANTS.map((v) => {
        let reason = null;
        if (weightKg !== null && weightKg > v.maxWeightKg) {
          reason = { key: "tdvdetail.unavailableWeight", vars: { kg: fmtKg(v.maxWeightKg) } };
        } else if (distanceKm !== null && distanceKm > v.maxDistanceKm) {
          reason = { key: "tdvdetail.unavailableDistance", vars: { km: fmtKg(v.maxDistanceKm) } };
        } else if (quotesState === "ok" && !Number.isFinite(quotes?.[v.id])) {
          reason = { key: "tdvdetail.unavailableQuote", vars: null };
        }
        const total = Number.isFinite(quotes?.[v.id]) ? quotes[v.id] : null;
        const fare = Number.isFinite(fares?.[v.id]) ? fares[v.id] : null;
        const discount =
          appliedPromo && total !== null && fare !== null
          && promoAppliesToService(appliedPromo, v.id)
          && promoMeetsMinOrder(appliedPromo, fare)
            ? calculateDiscount(appliedPromo, fare).discount
            : 0;
        return {
          ...v,
          eligible: reason === null,
          reason,
          total,
          discount,
          finalTotal: total === null ? null : total - discount,
        };
      }),
    [weightKg, distanceKm, quotes, fares, appliedPromo, quotesState, fmtKg],
  );
  const bestPriceId = useMemo(() => {
    let best = null;
    for (const v of evaluated) {
      if (v.eligible && v.finalTotal !== null && (best === null || v.finalTotal < best.finalTotal)) best = v;
    }
    return best ? best.id : null;
  }, [evaluated]);
  const selected = evaluated.find((v) => v.id === selectedService) || null;

  const quotesPending =
    quotesState === "loading" || quotesState === "idle" || routeState === "loading";
  const continueState = (() => {
    if (!size) return { disabled: true, label: tt("tdvdetail.continueChooseSize") };
    if (!selected) return { disabled: true, label: tt("tdvdetail.continueChooseService") };
    if (quotesPending) return { disabled: true, label: tt("tdvdetail.continueLoading") };
    if (quotesState === "error") return { disabled: true, label: tt("tdvdetail.continueQuoteError") };
    if (!selected.eligible || selected.total === null) {
      return { disabled: true, label: tt("tdvdetail.continueUnavailable") };
    }
    return { disabled: false, label: tt("tdvdetail.continue") };
  })();

  const senderPhone = maskPhone(user?.phone);
  const recipientPhone = maskPhone(recipient?.phone);
  const recipientFilled = Boolean(recipient?.name?.trim() || recipient?.phone?.trim());
  const stopList = Array.isArray(stops) ? stops : [];
  const destinationCount = 1 + stopList.length;
  const stopsFull = destinationCount >= MAX_DESTINATIONS;

  const sizeValue = (() => {
    if (!size) return null;
    const tier = TIERS.find((x) => x.id === size.tier);
    if (!tier) return null;
    if (Number.isFinite(size.weightKg) && size.weightKg > 0) {
      return tt("tdvdetail.sizeValueWeight", { tier: tt(tier.nameKey), kg: fmtKg(size.weightKg) });
    }
    return tt("tdvdetail.sizeValue", { tier: tt(tier.nameKey), kg: fmtKg(tier.maxKg) });
  })();

  const mapPickup = validPoint(pickup) ? { lat: pickup.lat, lon: pickup.lng, label: pickup.address || "" } : null;
  const mapDest = validPoint(destination)
    ? { lat: destination.lat, lon: destination.lng, label: destination.address || "" }
    : null;
  const mapRoute =
    route && Array.isArray(route.geometry) && route.geometry.length > 1 ? route.geometry : null;
  const effectiveRouteState = route ? "ok" : routeState || "loading";

  return (
    <div className="tdvd-page">
      <header className="tdvd-header">
        <button type="button" className="tdvd-back" onClick={onBack} aria-label={tt("tdvdetail.back")}>
          <Icon name="back" size={24} />
        </button>
        <h1 className="tdvd-title">{tt("tdvdetail.title")}</h1>
      </header>

      <main className="tdvd-main">
        {/* Pengirim / penerima + tukar */}
        <section className="tdvd-route-cards" aria-label={tt("tdvdetail.title")}>
          <button type="button" className="tdvd-address-card" onClick={onEditPickup} aria-label={tt("tdvdetail.editPickup")}>
            <span className="tdvd-address-icon tdvd-address-icon--pickup">
              <Icon name="arrowUp" size={20} />
            </span>
            <span className="tdvd-address-main">
              <span className="tdvd-address-label">{tt("tdvdetail.sender")}</span>
              <span className="tdvd-address-name">
                {user?.name?.trim() || tt("tdvdetail.senderUnknown")}
                <span className="tdvd-phone-chip">{senderPhone || tt("tdvdetail.phoneUnknown")}</span>
              </span>
              <span className="tdvd-address-text">{pickup?.address?.trim() || tt("tdvdetail.addressUnknown")}</span>
            </span>
            <Icon name="chevron" size={20} className="tdvd-chevron" />
          </button>

          {onSwap ? (
            <div className="tdvd-swap-row">
              <button type="button" className="tdvd-swap" onClick={onSwap} aria-label={tt("tdvdetail.swap")}>
                <Icon name="swap" size={20} />
              </button>
            </div>
          ) : null}

          <div className="tdvd-address-card tdvd-address-card--dest">
            <button
              type="button"
              className="tdvd-address-hit"
              onClick={onEditDestination}
              aria-label={tt("tdvdetail.editDestination")}
            >
              <span className="tdvd-address-icon tdvd-address-icon--dest">
                <Icon name="arrowDown" size={20} />
              </span>
              <span className="tdvd-address-main">
                <span className="tdvd-address-label">{tt("tdvdetail.recipient")}</span>
                {recipient?.name?.trim() ? (
                  <span className="tdvd-address-name">
                    {recipient.name.trim()}
                    {recipientPhone ? <span className="tdvd-phone-chip">{recipientPhone}</span> : null}
                  </span>
                ) : null}
                <span className="tdvd-address-text">
                  {destination?.address?.trim() || tt("tdvdetail.addressUnknown")}
                </span>
                {recipient?.note?.trim() ? (
                  <span className="tdvd-address-note">{recipient.note.trim()}</span>
                ) : null}
              </span>
              <Icon name="chevron" size={20} className="tdvd-chevron" />
            </button>
            <button type="button" className="tdvd-recipient-detail" onClick={() => setOpenSheet("recipient")}>
              <Icon name="user" size={18} />
              <span className="tdvd-recipient-detail-main">
                <strong>{recipientFilled ? tt("tdvdetail.editRecipientDetail") : tt("tdvdetail.addRecipientDetail")}</strong>
                <small>{tt("tdvdetail.recipientDetailHint")}</small>
              </span>
              <Icon name="chevron" size={18} className="tdvd-chevron" />
            </button>
          </div>
        </section>

        {/* Kirim sekaligus */}
        <section className="tdvd-card tdvd-multi">
          <div className="tdvd-multi-main">
            <h2 className="tdvd-card-title">{tt("tdvdetail.multiDrop")}</h2>
            <p className="tdvd-card-hint">{tt("tdvdetail.multiDropHint", { max: MAX_DESTINATIONS })}</p>
            {stopList.length > 0 ? (
              <ul className="tdvd-stop-list">
                {stopList.map((stop, i) => (
                  <li key={`${stop?.address || ""}-${i}`} className="tdvd-stop-row">
                    <span className="tdvd-stop-icon">
                      <Icon name="pin" size={16} />
                    </span>
                    <span className="tdvd-stop-main">
                      <small>{tt("tdvdetail.stopLabel", { n: i + 2 })}</small>
                      <span>{stop?.address?.trim() || tt("tdvdetail.addressUnknown")}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <button
            type="button"
            className="tdvd-add-stop"
            onClick={onAddStop}
            disabled={stopsFull || !onAddStop}
          >
            <Icon name="plus" size={16} />
            {stopsFull ? tt("tdvdetail.stopsFull", { max: MAX_DESTINATIONS }) : tt("tdvdetail.addStop")}
          </button>
        </section>

        {/* Ukuran & berat */}
        <button type="button" className="tdvd-card tdvd-row-card" onClick={() => setOpenSheet("size")}>
          <span className="tdvd-row-icon">
            <Icon name="box" size={22} />
          </span>
          <span className="tdvd-row-main">
            <strong>{tt("tdvdetail.sizeTitle")}</strong>
            <small>{tt("tdvdetail.sizeHint")}</small>
          </span>
          <span className={sizeValue ? "tdvd-row-value" : "tdvd-row-choose"}>
            {sizeValue || tt("tdvdetail.sizeChoose")}
          </span>
          <Icon name="chevron" size={20} className="tdvd-chevron" />
        </button>

        {/* Kode terima paket */}
        <section className="tdvd-card tdvd-code-card">
          <button
            type="button"
            className="tdvd-code-hit"
            onClick={() => setOpenSheet("code")}
            aria-label={tt("tdvdetail.codeSheetTitle")}
          >
            <span className="tdvd-row-icon">
              <Icon name="shield" size={22} />
            </span>
            <span className="tdvd-row-main">
              <strong className="tdvd-code-title-row">
                {tt("tdvdetail.codeTitle")}
                <span className="tdvd-badge tdvd-badge--new">{tt("tdvdetail.codeNew")}</span>
                <span className="tdvd-badge tdvd-badge--free">{tt("tdvdetail.codeFree")}</span>
              </strong>
              <small>{tt("tdvdetail.codeHint")}</small>
              <small className="tdvd-code-state">
                {codeEnabled ? tt("tdvdetail.codeOn") : tt("tdvdetail.codeOff")}
              </small>
            </span>
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(codeEnabled)}
            aria-label={tt("tdvdetail.codeToggle")}
            className={`tdvd-switch${codeEnabled ? " tdvd-switch--on" : ""}`}
            onClick={() => onCodeToggle?.(!codeEnabled)}
          >
            <span className="tdvd-switch-knob" aria-hidden="true" />
          </button>
        </section>

        {/* Peta rute asli */}
        <section className="tdvd-card tdvd-map-card">
          <h2 className="tdvd-card-title">{tt("tdvdetail.mapTitle")}</h2>
          {mapPickup || mapDest ? (
            <div className="tdvd-map-wrap">
              <TomTomMap
                pickup={mapPickup}
                dest={mapDest}
                route={mapRoute}
                height={220}
                dark={theme === "dark"}
                fitPadding={36}
              />
            </div>
          ) : (
            <p className="tdvd-map-empty">{tt("tdvdetail.routeNoPoints")}</p>
          )}
          {distanceKm !== null ? (
            <p className="tdvd-distance">
              <Icon name="pin" size={18} />
              {tt("tdvdetail.totalDistance", { km: fmtKm(distanceKm) })}
              {durationMin !== null ? (
                <span className="tdvd-distance-duration">
                  {tt("tdvdetail.estimateDuration", { duration: formatDuration(durationMin) })}
                </span>
              ) : null}
            </p>
          ) : effectiveRouteState === "error" ? (
            <div className="tdvd-route-state">
              <p>{tt("tdvdetail.routeError")}</p>
              {onRetryRoute ? (
                <button type="button" className="tdvd-retry" onClick={onRetryRoute}>
                  {tt("tdvdetail.retry")}
                </button>
              ) : null}
            </div>
          ) : mapPickup && mapDest ? (
            <p className="tdvd-route-state-text">{tt("tdvdetail.routeLoading")}</p>
          ) : null}
        </section>
      </main>

      {/* Bar bawah: layanan terpilih + Lanjut (tanpa menu bawah) */}
      <footer className="tdvd-bottombar">
        <div className="tdvd-bottombar-inner">
          <button
            type="button"
            className="tdvd-selected-service"
            onClick={() => {
              if (!validPoint(pickup)) onEditPickup?.();
              else if (!validPoint(destination)) onEditDestination?.();
              else setOpenSheet("service");
            }}
            aria-label={tt("tdvdetail.changeService")}
          >
            <span className="tdvd-selected-icon">
              <Icon name={selected ? selected.icon : "box"} size={24} />
            </span>
            <span className="tdvd-selected-main">
              <small>{tt("tdvdetail.selectedService")}</small>
              <strong>{selected ? tt(selected.nameKey) : tt("tdvdetail.noService")}</strong>
              <span className="tdvd-selected-price">
                {quotesPending ? (
                  <span className="tdvd-skeleton tdvd-skeleton--price" aria-label={tt("tdvdetail.quotesLoading")} />
                ) : selected && selected.finalTotal !== null && quotesState === "ok" ? (
                  <>
                    {selected.discount > 0 ? (
                      <s className="tdvd-price-strike">{rupiah(selected.total)}</s>
                    ) : null}
                    {rupiah(selected.finalTotal)}
                  </>
                ) : (
                  "—"
                )}
              </span>
            </span>
            <span className="tdvd-change-service">{tt("tdvdetail.changeService")}</span>
          </button>
          <button
            type="button"
            className="tdvd-continue"
            disabled={continueState.disabled}
            onClick={onContinue}
          >
            {continueState.label}
          </button>
        </div>
      </footer>

      {openSheet === "service" ? (
        <ServiceSheet
          tt={tt}
          fmtKg={fmtKg}
          formatDuration={formatDuration}
          evaluated={evaluated}
          bestPriceId={bestPriceId}
          selectedService={selectedService}
          onSelectService={onSelectService}
          quotesState={quotesState}
          quotesPending={quotesPending}
          onRetryQuotes={onRetryQuotes}
          durationMin={durationMin}
          arrivalClock={arrivalClock}
          distanceKm={distanceKm}
          fmtKm={fmtKm}
          voucherInfo={voucherInfo}
          onOpenVoucher={onOpenVoucher}
          continueState={continueState}
          onContinue={onContinue}
          onClose={closeSheet}
        />
      ) : null}

      {openSheet === "size" ? (
        <SizeSheet
          tt={tt}
          fmtKg={fmtKg}
          size={size}
          onSave={(next) => {
            onSizeChange?.(next);
            closeSheet();
          }}
          onClose={closeSheet}
        />
      ) : null}

      {openSheet === "code" ? (
        <CodeSheet
          tt={tt}
          codeEnabled={codeEnabled}
          onToggle={(v) => onCodeToggle?.(v)}
          onClose={closeSheet}
        />
      ) : null}

      {openSheet === "recipient" ? (
        <RecipientSheet
          tt={tt}
          recipient={recipient}
          onSave={(next) => {
            onRecipientChange?.(next);
            closeSheet();
          }}
          onClose={closeSheet}
        />
      ) : null}
    </div>
  );
}

// Kerangka sheet bersama: ketuk area gelap menutup dan overlay
// ter-unmount total (tidak ada sisa overlay/pointer-events).
function SheetShell({ label, onClose, children, className = "", style, onHeaderPointerDown, onHeaderPointerMove, onHeaderPointerUp }) {
  return (
    <div
      className="tdvd-sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`tdvd-sheet ${className}`} role="dialog" aria-modal="true" aria-label={label} style={style}>
        <div
          className="tdvd-sheet-drag"
          onPointerDown={onHeaderPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={onHeaderPointerUp}
          onPointerCancel={onHeaderPointerUp}
        >
          <span className="tdvd-sheet-handle" aria-hidden="true" />
        </div>
        {children}
      </div>
    </div>
  );
}

function SheetHead({ title, subtitle, tt, onClose }) {
  return (
    <div className="tdvd-sheet-head">
      <div className="tdvd-sheet-head-main">
        <h2 className="tdvd-sheet-title">{title}</h2>
        {subtitle ? <p className="tdvd-sheet-subtitle">{subtitle}</p> : null}
      </div>
      <button type="button" className="tdvd-sheet-close" onClick={onClose} aria-label={tt("tdvdetail.close")}>
        <Icon name="close" size={20} />
      </button>
    </div>
  );
}

// Sheet layanan: daftar 9 varian bisa digeser sentuh sampai Fuso;
// pegangan seret ke atas membesarkan, ke bawah mengecil/menutup.
function ServiceSheet({
  tt,
  fmtKg,
  formatDuration,
  evaluated,
  bestPriceId,
  selectedService,
  onSelectService,
  quotesState,
  quotesPending = false,
  onRetryQuotes,
  durationMin,
  arrivalClock = null,
  distanceKm,
  fmtKm,
  voucherInfo,
  onOpenVoucher,
  continueState,
  onContinue,
  onClose,
}) {
  const BASE_VH = 74;
  const FULL_VH = 92;
  const [heightVh, setHeightVh] = useState(BASE_VH);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(null);

  const onHeaderPointerDown = (e) => {
    dragRef.current = { startY: e.clientY, startVh: heightVh, pointerId: e.pointerId };
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onHeaderPointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dyVh = ((e.clientY - drag.startY) / window.innerHeight) * 100;
    setHeightVh(Math.min(FULL_VH, Math.max(30, drag.startVh - dyVh)));
  };
  const onHeaderPointerUp = (e) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (heightVh < 52) {
      setHeightVh(BASE_VH);
      onClose();
    } else if (heightVh > 83) {
      setHeightVh(FULL_VH);
    } else {
      setHeightVh(BASE_VH);
    }
  };

  const subtitle =
    distanceKm !== null && durationMin !== null
      ? tt("tdvdetail.serviceRouteSummary", { km: fmtKm(distanceKm), duration: formatDuration(durationMin) })
      : tt("tdvdetail.serviceSheetHint");

  return (
    <SheetShell
      label={tt("tdvdetail.serviceSheetTitle")}
      onClose={onClose}
      className={`tdvd-sheet--service${dragging ? " tdvd-sheet--dragging" : ""}`}
      style={{ height: `${heightVh}dvh` }}
      onHeaderPointerDown={onHeaderPointerDown}
      onHeaderPointerMove={onHeaderPointerMove}
      onHeaderPointerUp={onHeaderPointerUp}
    >
      <SheetHead title={tt("tdvdetail.serviceSheetTitle")} subtitle={subtitle} tt={tt} onClose={onClose} />

      {quotesState === "error" ? (
        <div className="tdvd-quotes-error" role="alert">
          <p>{tt("tdvdetail.quotesError")}</p>
          {onRetryQuotes ? (
            <button type="button" className="tdvd-retry" onClick={onRetryQuotes}>
              {tt("tdvdetail.retry")}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="tdvd-service-list" role="listbox" aria-label={tt("tdvdetail.serviceSheetTitle")}>
        {evaluated.map((v) => {
          const isSelected = v.id === selectedService;
          return (
            <button
              key={v.id}
              type="button"
              role="option"
              aria-selected={isSelected}
              disabled={!v.eligible}
              className={`tdvd-service-card${isSelected ? " tdvd-service-card--selected" : ""}${
                v.eligible ? "" : " tdvd-service-card--unavailable"
              }`}
              onClick={() => onSelectService?.(v.id)}
            >
              <span className="tdvd-service-icon">
                <Icon name={v.icon} size={28} />
              </span>
              <span className="tdvd-service-main">
                <span className="tdvd-service-name-row">
                  <strong>{tt(v.nameKey)}</strong>
                  {v.sameDay ? <span className="tdvd-badge tdvd-badge--sameday">{tt("tdvdetail.sameDayChip")}</span> : null}
                  {bestPriceId === v.id ? (
                    <span className="tdvd-badge tdvd-badge--best">{tt("tdvdetail.bestPrice")}</span>
                  ) : null}
                  {isSelected ? (
                    <span className="tdvd-service-check" aria-hidden="true">
                      <Icon name="check" size={14} />
                    </span>
                  ) : null}
                </span>
                <span className="tdvd-service-meta">
                  <span className="tdvd-estimate-chip">
                    {v.sameDay
                      ? tt("tdvdetail.sameDay")
                      : durationMin !== null
                        ? `${tt("tdvdetail.estimateDuration", { duration: formatDuration(durationMin) })}${arrivalClock ? ` · ±${arrivalClock}` : ""}`
                        : tt("tdvdetail.estimatePending")}
                  </span>
                  <span>{tt("tdvdetail.maxKg", { kg: fmtKg(v.maxWeightKg) })}</span>
                </span>
                {!v.eligible || !v.sameDay ? (
                  <span className={`tdvd-service-note${v.eligible ? "" : " tdvd-service-note--unavailable"}`}>
                    {v.eligible ? tt("tdvdetail.instantPickup") : tt(v.reason.key, v.reason.vars || undefined)}
                  </span>
                ) : null}
              </span>
              <span className="tdvd-service-price">
                {quotesPending ? (
                  <span className="tdvd-skeleton tdvd-skeleton--price" aria-label={tt("tdvdetail.quotesLoading")} />
                ) : v.finalTotal !== null && quotesState === "ok" ? (
                  <>
                    {v.discount > 0 ? <s className="tdvd-price-strike">{rupiah(v.total)}</s> : null}
                    {rupiah(v.finalTotal)}
                  </>
                ) : (
                  "—"
                )}
              </span>
            </button>
          );
        })}
        <p className="tdvd-estimate-note">{tt("tdvdetail.estimateNote")}</p>
      </div>

      <div className="tdvd-sheet-footer">
        {voucherInfo || onOpenVoucher ? (
          <button
            type="button"
            className="tdvd-voucher-bar"
            onClick={onOpenVoucher}
            disabled={!onOpenVoucher}
          >
            <span className="tdvd-voucher-icon">
              <Icon name="ticket" size={22} />
            </span>
            <span className="tdvd-voucher-main">
              <strong>{voucherInfo?.label?.trim() || tt("tdvdetail.voucherDefault")}</strong>
              <small>{voucherInfo?.sub?.trim() || tt("tdvdetail.voucherHint")}</small>
            </span>
            <Icon name="chevron" size={20} className="tdvd-chevron" />
          </button>
        ) : null}
        <button
          type="button"
          className="tdvd-continue"
          disabled={continueState.disabled}
          onClick={onContinue}
        >
          {continueState.label}
        </button>
      </div>
    </SheetShell>
  );
}

// Sheet Ukuran & berat: tier Kecil/Sedang/Besar + rentang berat /
// custom kg + catatan barang sering dikirim + Simpan.
function SizeSheet({ tt, fmtKg, size, onSave, onClose }) {
  const [tier, setTier] = useState(size?.tier || null);
  const [weightKg, setWeightKg] = useState(
    Number.isFinite(size?.weightKg) && size.weightKg > 0 ? size.weightKg : null,
  );
  const [custom, setCustom] = useState(
    Number.isFinite(size?.weightKg) && size.weightKg > 0 ? String(size.weightKg).replace(".", ",") : "",
  );
  const [error, setError] = useState(false);
  const errorRef = useRef(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error]);
  const activeTier = TIERS.find((x) => x.id === tier) || null;
  const motorMax = VARIANTS.find((v) => v.id === "dmotor").maxWeightKg;
  const mobilMax = VARIANTS.find((v) => v.id === "dmobil").maxWeightKg;

  const chooseTier = (nextTier) => {
    setTier(nextTier);
    setError(false);
    // Berat lama di luar tier baru dibuang supaya tidak menyesatkan.
    if (weightKg !== null && tierOfWeight(weightKg) !== nextTier && nextTier !== "besar") {
      setWeightKg(null);
      setCustom("");
    }
  };
  const chooseRange = (upperKg) => {
    setWeightKg(upperKg);
    setCustom("");
    setError(false);
  };
  const onCustomChange = (value) => {
    setCustom(value);
    setError(false);
    const parsed = Number(value.replace(",", "."));
    if (value.trim() && Number.isFinite(parsed) && parsed > 0) {
      setWeightKg(parsed);
      setTier(tierOfWeight(parsed));
    } else {
      setWeightKg(null);
    }
  };
  const save = () => {
    if (!tier) return;
    if (custom.trim() && (weightKg === null || weightKg <= 0)) {
      setError(true);
      return;
    }
    onSave({ tier, weightKg });
  };

  return (
    <SheetShell label={tt("tdvdetail.sizeSheetTitle")} onClose={onClose} className="tdvd-sheet--scroll">
      <SheetHead
        title={tt("tdvdetail.sizeSheetTitle")}
        subtitle={tt("tdvdetail.sizeSheetHint")}
        tt={tt}
        onClose={onClose}
      />
      <div className="tdvd-sheet-body">
        <div className="tdvd-tier-list" role="radiogroup" aria-label={tt("tdvdetail.sizeSheetTitle")}>
          {TIERS.map((x) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={tier === x.id}
              className={`tdvd-tier-card${tier === x.id ? " tdvd-tier-card--selected" : ""}`}
              onClick={() => chooseTier(x.id)}
            >
              <span className="tdvd-tier-icon">
                <Icon name="box" size={x.id === "kecil" ? 20 : x.id === "sedang" ? 26 : 32} />
              </span>
              <span className="tdvd-tier-main">
                <strong>
                  {tt(x.nameKey)} · {tt("tdvdetail.tierMaxKg", { kg: fmtKg(x.maxKg) })}
                </strong>
                <small>{tt(x.descKey)}</small>
              </span>
              {tier === x.id ? (
                <span className="tdvd-service-check" aria-hidden="true">
                  <Icon name="check" size={14} />
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {activeTier ? (
          <>
            <h3 className="tdvd-sheet-section-title">{tt("tdvdetail.weightRange")}</h3>
            <div className="tdvd-range-chips">
              {activeTier.ranges.map(([from, to]) => (
                <button
                  key={`${from}-${to}`}
                  type="button"
                  className={`tdvd-range-chip${weightKg === to && !custom.trim() ? " tdvd-range-chip--on" : ""}`}
                  onClick={() => chooseRange(to)}
                >
                  {tt("tdvdetail.weightRangeKg", { from: fmtKg(from), to: fmtKg(to) })}
                </button>
              ))}
            </div>
            <p className="tdvd-frequent">
              <strong>{tt("tdvdetail.frequentTitle")}:</strong> {tt(activeTier.frequentKey)}
            </p>
          </>
        ) : null}

        <label className="tdvd-field">
          <span>{tt("tdvdetail.weightCustom")}</span>
          <input
            type="text"
            inputMode="decimal"
            value={custom}
            placeholder={tt("tdvdetail.weightCustomPlaceholder")}
            onChange={(e) => onCustomChange(e.target.value)}
          />
          <small>{tt("tdvdetail.weightCustomHint")}</small>
        </label>
        <p className="tdvd-capacity-note">
          {tt("tdvdetail.capacityNote", { motor: fmtKg(motorMax), mobil: fmtKg(mobilMax) })}
        </p>
        {error ? (
          <p className="tdvd-form-error" role="alert" ref={errorRef}>
            {tt("tdvdetail.weightInvalid")}
          </p>
        ) : null}
      </div>
      <div className="tdvd-sheet-footer">
        <button type="button" className="tdvd-continue" disabled={!tier} onClick={save}>
          {tt("tdvdetail.save")}
        </button>
      </div>
    </SheetShell>
  );
}

// Sheet penjelasan Kode terima paket: standby chat/telepon -> cek
// kode -> terima baru kasih kode + info kode 4 digit + FAQ ringkas.
function CodeSheet({ tt, codeEnabled, onToggle, onClose }) {
  const steps = [
    { icon: "chat", titleKey: "tdvdetail.codeStep1Title", descKey: "tdvdetail.codeStep1Desc" },
    { icon: "key", titleKey: "tdvdetail.codeStep2Title", descKey: "tdvdetail.codeStep2Desc" },
    { icon: "shield", titleKey: "tdvdetail.codeStep3Title", descKey: "tdvdetail.codeStep3Desc" },
  ];
  const faqs = [
    ["tdvdetail.codeFaq1Q", "tdvdetail.codeFaq1A"],
    ["tdvdetail.codeFaq2Q", "tdvdetail.codeFaq2A"],
    ["tdvdetail.codeFaq3Q", "tdvdetail.codeFaq3A"],
  ];
  return (
    <SheetShell label={tt("tdvdetail.codeSheetTitle")} onClose={onClose} className="tdvd-sheet--scroll">
      <SheetHead title={tt("tdvdetail.codeSheetTitle")} subtitle={tt("tdvdetail.codeSheetHint")} tt={tt} onClose={onClose} />
      <div className="tdvd-sheet-body">
        <ol className="tdvd-code-steps">
          {steps.map((step, i) => (
            <li key={step.titleKey} className="tdvd-code-step">
              <span className="tdvd-code-step-icon">
                <Icon name={step.icon} size={22} />
                <span className="tdvd-code-step-num" aria-hidden="true">
                  {i + 1}
                </span>
              </span>
              <span className="tdvd-code-step-main">
                <strong>{tt(step.titleKey)}</strong>
                <small>{tt(step.descKey)}</small>
              </span>
            </li>
          ))}
        </ol>
        <p className="tdvd-code-warn">
          <Icon name="shield" size={18} />
          {tt("tdvdetail.codeWarn")}
        </p>
        <h3 className="tdvd-sheet-section-title">{tt("tdvdetail.codeFaqTitle")}</h3>
        <div className="tdvd-faq-list">
          {faqs.map(([q, a]) => (
            <div key={q} className="tdvd-faq-item">
              <strong>{tt(q)}</strong>
              <p>{tt(a)}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="tdvd-sheet-footer">
        <button
          type="button"
          className={codeEnabled ? "tdvd-secondary-btn" : "tdvd-continue"}
          onClick={() => {
            onToggle(!codeEnabled);
            onClose();
          }}
        >
          {codeEnabled ? tt("tdvdetail.codeDisable") : tt("tdvdetail.codeEnable")}
        </button>
      </div>
    </SheetShell>
  );
}

// Sheet detail penerima: nama / HP / catatan.
function RecipientSheet({ tt, recipient, onSave, onClose }) {
  const [name, setName] = useState(recipient?.name || "");
  const [phone, setPhone] = useState(recipient?.phone || "");
  const [note, setNote] = useState(recipient?.note || "");
  const [error, setError] = useState(false);
  const hadDetail = Boolean(recipient?.name?.trim() || recipient?.phone?.trim() || recipient?.note?.trim());

  const save = () => {
    const digits = phone.replace(/\D/g, "");
    // HP Indonesia: 08… / 628… / +628…, total 10-15 digit.
    const phoneOk = /^(0|62)8\d{8,12}$/.test(digits);
    if (!name.trim() || !phoneOk) {
      setError(true);
      return;
    }
    onSave({ name: name.trim(), phone: phone.trim(), note: note.trim() });
  };

  return (
    <SheetShell label={tt("tdvdetail.recipientSheetTitle")} onClose={onClose} className="tdvd-sheet--scroll">
      <SheetHead title={tt("tdvdetail.recipientSheetTitle")} tt={tt} onClose={onClose} />
      <div className="tdvd-sheet-body">
        <label className="tdvd-field">
          <span>{tt("tdvdetail.recipientName")}</span>
          <input
            type="text"
            autoComplete="name"
            value={name}
            placeholder={tt("tdvdetail.recipientNamePlaceholder")}
            onChange={(e) => {
              setName(e.target.value);
              setError(false);
            }}
          />
        </label>
        <label className="tdvd-field">
          <span>{tt("tdvdetail.recipientPhone")}</span>
          <input
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            value={phone}
            placeholder={tt("tdvdetail.recipientPhonePlaceholder")}
            onChange={(e) => {
              setPhone(e.target.value);
              setError(false);
            }}
          />
        </label>
        <label className="tdvd-field">
          <span>{tt("tdvdetail.recipientNote")}</span>
          <textarea
            rows={3}
            value={note}
            placeholder={tt("tdvdetail.recipientNotePlaceholder")}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {error ? (
          <p className="tdvd-form-error" role="alert">
            {tt("tdvdetail.recipientInvalid")}
          </p>
        ) : null}
      </div>
      <div className="tdvd-sheet-footer">
        <button type="button" className="tdvd-continue" onClick={save}>
          {tt("tdvdetail.save")}
        </button>
        {hadDetail ? (
          <button
            type="button"
            className="tdvd-secondary-btn"
            onClick={() => onSave({ name: "", phone: "", note: "" })}
          >
            {tt("tdvdetail.recipientClear")}
          </button>
        ) : null}
      </div>
    </SheetShell>
  );
}
