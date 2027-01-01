"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SERVICES_PUBLIC, rupiah, APP_FEE } from "../lib/services-public";
import { useFareQuotes, quoteKey } from "../lib/fare-quote-client";

import { PROMOS, findPromo, promoAppliesToService, promoMeetsMinOrder, calculateDiscount, SERVICE_KEY_TO_LABEL } from "../lib/promos";
import { pickBestMerchantPromo } from "../lib/tinulung-merchant-promo";
import { statusEfektif } from "../lib/tinulung-merchant-hours";
import { idempotencyKeyForIntent } from "../lib/tinulung-order-guard";
import { routeVia, locateMe, locatePrecise, readPrecisePickup } from "../lib/tomtom";
import { apiFetch, fetchMySession, formatDateTime } from "../lib/tinulung-api";
import { getSession } from "../lib/dashboard";
import { fetchSavedPlaces } from "./savedPlaces";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";
import OrderMapPanel from "./OrderMapPanel";
import AddressInput from "./AddressInput";
import ScheduleSheet from "./ScheduleSheet";
import SearchingDriverScreen from "./SearchingDriverScreen";
import ServiceIcon, { PastelServiceIcon } from "./ServiceIcon";

// Katalog publik tanpa rumus tarif (temuan audit 8): konstanta
// base/perKm tidak ada di bundle klien; total tampil dari
// fare-quote server. Tier Hemat turunan tidak tampil di wizard
// lama ini (tampilan sama seperti sebelumnya).
const SERVICES = SERVICES_PUBLIC.filter((s) => !s.tierOnly);

// Ikon SVG per layanan; ubin ikon dimonokromkan rebuild customer
// (chip abu + ikon ink lewat override .rb-customer di
// ui-wizard.css) apa pun tone yang diteruskan di sini.
const SERVICE_ICON = {
  motor: "motor",
  bike_comfort: "motor",
  hemat: "car",
  xl: "car",
  dmotor: "box",
  dmobil: "box",
  dhemat: "box",
  dpickup: "truck",
  dbox: "box",
  dvan: "truck",
  dcde: "truck",
  dcdd: "truck",
  dfuso: "truck",
  tmart: "store",
  tshop: "bag",
  tfood: "food",
};
const SERVICE_TONE = {
  motor: "blue", bike_comfort: "blue", hemat: "sky", xl: "sky",
  dmotor: "violet", dmobil: "violet", dhemat: "violet", dpickup: "violet",
  dbox: "violet", dvan: "violet", dcde: "violet", dcdd: "violet",
  dfuso: "violet", tmart: "teal", tshop: "pink", tfood: "peach",
};

// Kapasitas kartu layanan langkah 4 ada di kamus (order.capacity.*)


// Label kategori ada di kamus (order.cat*) — di sini hanya id + kinds.
const CATEGORIES = [
  { id: "all", kinds: null },
  { id: "penumpang", kinds: ["Penumpang"] },
  { id: "delivery", kinds: ["Delivery"] },
  { id: "belanja", kinds: ["Belanja"] },
  { id: "makanan", kinds: ["Makanan"] },
];
const PAYMENTS = ["Tunai", "QRIS", "Saldo Bakulanku"];
// Jalur A #1: QRIS order belum live (invoice+callback belum ada,
// server menolak payment QRIS) — tampil nonaktif berlabel jujur.
const PAYMENTS_UNAVAILABLE = new Set(["QRIS"]);
// Cara bayar yang tampil ke pelanggan -> nilai yang diterima server
// (POST /api/tinulung/orders menerima "Tunai" | "Saldo"; "QRIS"
// ditolak QRIS_UNAVAILABLE sampai invoice+callback order live).
const PAYMENT_VALUE = { Tunai: "Tunai", QRIS: "QRIS", "Saldo Bakulanku": "Saldo" };

// Kelompok layanan per ubin Beranda: ubin yang diklik pelanggan
// menentukan layanan awal + kelompok yang tampil di langkah 4.
// Tanpa initialService, semua layanan tampil seperti sebelumnya.
const TILE_GROUPS = {
  motor: ["motor", "bike_comfort"],
  hemat: ["hemat", "xl"],
  dmotor: ["dmotor", "dmobil", "dhemat", "dpickup", "dbox", "dvan", "dcde", "dcdd", "dfuso"],
  tmart: ["tmart"],
  tshop: ["tshop"],
  tfood: ["tfood"],
};


// Nama bulan/hari kalender diambil dari locale aktif di dalam komponen
// (MONTHS/WEEKDAYS) — kalender ala Uber: minggu diawali Minggu.

function kmText(km) {
  return String(km).replace(".", ",");
}

function toDateInput(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Pesan error server (kode dari envelope { ok:false, error, code })
// dipetakan ke kunci kamus (order.err.*) — jangan pernah tampilkan
// kode mentah seperti DISTANCE_LIMIT / WEIGHT_LIMIT, dan jangan ubah
// pesan mentah server yang tidak dikenal (diteruskan apa adanya).
const FRIENDLY_ERROR_KEYS = {
  DISTANCE_LIMIT: "order.err.distanceLimit",
  WEIGHT_LIMIT: "order.err.weightLimit",
  INVALID_BODY: "order.err.invalidBody",
  INVALID_SERVICE: "order.err.invalidService",
  NO_TARIFF: "order.err.noTariff",
  INVALID_PAYMENT: "order.err.invalidPayment",
  INVALID_LOCATION: "order.err.invalidLocation",
  INVALID_ADDRESS: "order.err.invalidAddress",
  INVALID_DISTANCE: "order.err.invalidDistance",
  INVALID_STATUS: "order.err.invalidStatus",
  FORBIDDEN: "order.err.forbidden",
  NOT_FOUND: "order.err.notFound",
  PROMO_NOT_ELIGIBLE: "order.err.promoNotEligible",
  PROMO_NOT_AVAILABLE: "order.err.promoNotAvailable",
  INVALID_PROMO: "order.err.invalidPromo",
  PROMO_UNAVAILABLE: "order.err.merchantPromoUnavailable",
  DISTANCE_UNREASONABLE: "order.err.distanceUnreasonable",
  MERCHANT_CLOSED: "order.err.merchantClosed",
  MENU_UNAVAILABLE: "order.err.menuUnavailable",
};
function friendlyError(result, t) {
  const code = result?.data?.code || result?.data?.error || null;
  if (code && FRIENDLY_ERROR_KEYS[code]) return t(FRIENDLY_ERROR_KEYS[code]);
  const raw = result?.error;
  if (raw === "unavailable") return t("order.err.unavailable");
  if (raw === "not-configured") return t("order.err.notConfigured");
  if (typeof raw === "string" && raw && !/^HTTP \d+$/.test(raw)) return raw;
  return t("order.err.generic");
}

// Chip jadwal + penumpang (dipakai ulang SAMA PERSIS di langkah 1 dan
// langkah 4, seperti Uber): "Sekarang" membuka halaman jadwal (langkah 3),
// "Untuk saya" membuka dialog penumpang (langkah 2).
function WhenWhoChips({ whenLabel, whoLabel, onWhen, onWho, t }) {
  return (
    <div className="qo-chips" role="group" aria-label={t("order.chipsAria")}>
      <button type="button" className="qo-chip ui-chip" onClick={onWhen}>
        <ServiceIcon name="clock" size={16} />
        <span>{whenLabel}</span>
        <span className="qo-chip-chev" aria-hidden="true"><ServiceIcon name="chevron" size={14} /></span>
      </button>
      <button type="button" className="qo-chip ui-chip" onClick={onWho}>
        <ServiceIcon name="user" size={16} />
        <span>{whoLabel}</span>
        <span className="qo-chip-chev" aria-hidden="true"><ServiceIcon name="chevron" size={14} /></span>
      </button>
    </div>
  );
}

// Ringkasan rute kecil (jemput → tujuan + jarak/menit) — tampil di
// langkah 3, seperti Uber yang selalu menampilkan ringkasan perjalanan
// di tiap layarnya. km = null berarti jarak BELUM terhitung: tampilkan
// status memuat, JANGAN angka contoh sebagai jarak nyata (satu sumber
// kebenaran: hanya jarak TomTom yang sudah terhitung yang ditampilkan).
function RouteMini({ pickup, dest, km, minutes, loading, failed, t }) {
  return (
    <div className="qo-route-mini ui-route-card wz-route-mini">
      <p className="qo-route-mini-line">
        <span className="qo-route-mini-dot" aria-hidden="true" />
        <span className="qo-route-mini-text">{pickup} → {dest}</span>
      </p>
      <p className="qo-route-mini-meta">
        {km != null
          ? `${kmText(km)} km${minutes ? ` · ±${minutes} menit` : ""}`
          : loading
            ? t("order.calcRoute")
            : failed
              ? t("order.routeFailed")
              : t("order.routeMiniEmpty")}
      </p>
    </div>
  );
}

// Wizard pemesanan bertahap (pola langkah-demi-langkah ala Uber —
// yang ditiru hanya POLANYA, bukan merek/warna/teks/aset Uber).
// Tata letak per layar (observasi m.uber.com, 10 Des 2026; revisi
// perbandingan visual HP, 10 Des 2026 — tetap BIRU Bakulanku):
//   - Langkah 1 "Rencanakan perjalanan" (layar "Plan your ride"):
//     halaman putih polos TANPA peta dan TANPA indikator langkah —
//     tombol kembali, judul besar di tengah, dua kolom lokasi abu-abu
//     (ikon titik/kotak), saran alamat + baris "Pilih dari peta" dan
//     tombol "Pakai lokasi saya", chip "Sekarang"/"Untuk saya".
//     "Pilih dari peta" membuka pemilih titik di peta (overlay).
//   - Langkah 2 "Untuk siapa" (dialog "Choose a rider"): bottom sheet
//     di atas overlay redup — "Saya" / "Pesan untuk orang lain".
//   - Langkah 3 "Kapan dijemput" (halaman penuh "When do you want to
//     be picked up?"): toggle tersegmentasi, kolom tanggal (kalender
//     mengambang) + jam (dropdown mengambang, format 24 jam),
//     toggle "Dijemput pukul"/"Tiba pukul", manfaat, "Lanjut"/"Hapus".
//   - Langkah 4 "Pilih layanan" (layar "Choose a ride"): peta TomTom
//     full-width di atas + bottom sheet — kartu layanan horizontal
//     (ikon, nama + kapasitas, harga) SELALU tampil (tidak menunggu
//     rute), chip jadwal/penumpang, baris cara bayar, tombol pesan.
//     Zoom jadi satu pill bertumpuk; callout "Dari/Ke" jadi kartu putih.
// Semua state hidup di komponen ini, jadi isian BERTAHAN saat pindah
// langkah maju/mundur. Total tampil saja (tanpa /km), dari
// fare-quote server untuk jarak yang sama dengan distance_km order
// (dibulatkan 0,1 km) — harga tampil = harga ditagih walau tarif
// DB diubah admin. Order dibuat lewat
// POST /api/tinulung/orders; order biasa lalu dispatch + arah ke
// /dashboard/aktivitas, order terjadwal TIDAK dispatch dan menampilkan
// panel konfirmasi di tempat. Alamat tersimpan (GET /places) tampil
// di daftar saran langkah 1 bila pengguna masuk — lihat efek
// savedPlaces di bawah.
// Jarak: SATU sumber kebenaran — hanya jarak TomTom yang sudah terhitung
// (routeKm) yang tampil sebagai jarak perjalanan; sebelum terhitung,
// tampilkan status memuat, bukan angka contoh. Format jam 24 jam
// (konvensi Indonesia), bukan 12 jam seperti Uber.
// Props: showOrderOptions (filter kategori + jarak perkiraan, hanya bila
// tanpa initialService), initialService (id layanan dari ubin Beranda),
// initialSvc (id varian persis, mis. "bike_comfort" dari "Pesan lagi"),
// initialRoute (jemput + tujuan terisi otomatis dari "Pesan lagi",
// atau tujuan saja dari kolom pencarian Beranda — lihat
// pesan-cepat/page.jsx), dan initialStops (daftar stop lama dari
// "Pesan lagi": [{ label, lat, lon }], maks 5).
export default function QuickOrder({ showOrderOptions = true, initialService = null, initialSvc = null, initialRoute = null, initialStops = null, initialPromo = null }) {
  const { lang, t } = useLanguage();
  const { theme } = useTheme();
  const dark = theme === "dark";
  // Tick 30 dtk: jam sampai kartu layanan tidak basi.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  // Latar terpilih/banner monokrom: chip abu var(--ui-selected)
  // + override .rb-customer di ui-wizard.css.
  const locale = lang === "en" ? "en-GB" : "id-ID";
  // Nama bulan/hari kalender dari locale aktif (4 Jan 2026 = Minggu).
  const MONTHS = useMemo(() => Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleDateString(locale, { month: "long" })), [locale]);
  const MONTHS_SHORT = useMemo(() => Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleDateString(locale, { month: "short" })), [locale]);
  const WEEKDAYS = useMemo(() => Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 4 + i).toLocaleDateString(locale, { weekday: "short" })), [locale]);
  // Teks promo: field *_en HANYA bila bahasa aktif English,
  // fallback teks Indonesia. (Tanpa gate lang, kartu voucher
  // akan tampil Inggris juga dalam mode Indonesia.)
  const promoField = (pr, field) => (pr && lang === "en" && pr[`${field}_en`] ? pr[`${field}_en`] : pr ? pr[field] : "");
  const promoTitle = (pr) => promoField(pr, "title");
  // Label cara bayar yang tampil (nilai state tetap kanonis Indonesia).
  const payLabel = (m) => (m === "Tunai" ? t("order.payCash") : m === "QRIS" ? t("order.payQris") : m === "Saldo Bakulanku" ? t("order.payBalance") : m);
  // Label pendek untuk sel kiri baris bayar+voucher (Saldo/Tunai/QRIS).
  const payShort = (m) => (m === "Saldo Bakulanku" ? t("order.payBalanceShort") : payLabel(m));
  const catLabel = (c) => (c.id === "all" ? t("order.catAll") : c.id === "penumpang" ? t("order.catPassenger") : c.id === "delivery" ? t("order.catDelivery") : c.id === "belanja" ? t("order.catShopping") : t("order.catFood"));
  // Alasan voucher tidak berlaku (klien saja; alasan dari server
  // diteruskan apa adanya di promoSheetItems).
  function voucherReason(pr) {
    const label = SERVICE_KEY_TO_LABEL[svcId];
    if (!label) return t("order.voucherReasonUnavailable");
    if (!pr.services.includes(label)) {
      return t("order.voucherReasonService").replace("{label}", promoField(pr, "serviceLabel"));
    }
    if (!promoMeetsMinOrder(pr, total)) {
      return t("order.voucherReasonMin").replace("{min}", (pr.minOrder || 0).toLocaleString(locale));
    }
    return null;
  }
  const groupIds = TILE_GROUPS[initialService] || null;
  // "Pesan lagi": varian persis dari order sebelumnya bila valid
  // (dan tidak comingSoon); bila tidak, varian pertama kelompok
  // (atau Hemat bila tanpa kelompok).
  const initialSvcId = initialSvc && SERVICES.some((s) => s.id === initialSvc && !s.comingSoon)
    ? initialSvc
    : groupIds ? groupIds[0] : "hemat";

  // "Pesan lagi" (dari Aktivitas): jemput + tujuan terisi otomatis
  // (label + koordinat dari query param). Bila keduanya lengkap,
  // wizard langsung dibuka di langkah 4 ("Choose a ride") seperti
  // alur "Mau lagi" Gojek; bila tidak lengkap, dibuka kosong seperti
  // biasa (tanpa prefill sebagian).
  // PENGECUALIAN — tujuan saja (dari kolom pencarian Beranda):
  // hasInitialDest benar bila tujuan lengkap walau jemput kosong —
  // kolom tujuan terisi, wizard TETAP mulai di langkah 1 dengan
  // kolom jemput kosong. "Pesan lagi" tidak berubah.
  const hasInitialRoute = Boolean(
    initialRoute && initialRoute.pickup && initialRoute.dest
    && Number.isFinite(initialRoute.pickup.lat) && Number.isFinite(initialRoute.pickup.lon)
    && Number.isFinite(initialRoute.dest.lat) && Number.isFinite(initialRoute.dest.lon),
  );
  const hasInitialDest = Boolean(
    initialRoute && initialRoute.dest
    && Number.isFinite(initialRoute.dest.lat) && Number.isFinite(initialRoute.dest.lon),
  );
  const [step, setStep] = useState(hasInitialRoute ? 4 : 1);
  // Sheet langkah 4 ala Gojek (video referensi Andrea 11 Des 01:42 WIB):
  // peta full di background, sheet mengambang di atasnya dan bisa
  // digeser naik/turun dengan halus (ikuti jari + snap beranimasi).
  // Ke atas = keterangan lengkap, ke bawah = ringkasan (total +
  // layanan yang dipilih). Seret hanya dari gagang sheet, bukan
  // dari isi, supaya gulir daftar layanan tidak terganggu.
  // Mekanisme: sheet selalu merender ringkasan + isi lengkap
  // bertumpuk; posisinya diatur --qo-sheet-offset (translateY):
  // 0 = terbuka penuh, collapsedOffset = hanya ringkasan yang
  // terlihat (sisanya terpotong di bawah stage). Transisi CSS
  // memberi snap yang halus; saat diseret transisi dimatikan
  // supaya sheet mengikuti jari 1:1.
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const sheetRef = useRef(null);
  const sheetPeekRef = useRef(null);
  const sheetFullRef = useRef(null);
  const footerRef = useRef(null);
  const footerHeightRef = useRef(96);
  const sheetDragRef = useRef(null);
  const sheetCollapsedRef = useRef(0);
  const sheetExpandedRef = useRef(false);
  sheetExpandedRef.current = sheetExpanded;
  function sheetSetOffset(px, animate) {
    const el = sheetRef.current;
    if (!el) return;
    el.classList.toggle("qo-sheet--dragging", !animate);
    el.style.setProperty("--qo-sheet-offset", `${Math.max(0, Math.round(px))}px`);
  }
  function sheetMeasure() {
    const el = sheetRef.current;
    const full = sheetFullRef.current;
    if (!el || !full) return 0;
    // Pengukuran MURNI layout (offsetTop/scrollHeight/offsetHeight),
    // bukan getBoundingClientRect: kebal terhadap scroll isi sheet,
    // transform translateY, dan env(safe-area). Selisih ~15px pada
    // pengukuran rect membuat judul "Pilih layanan" tetap mengintip
    // di build sebelumnya (cek HP 11 Des 02:36 WIB).
    // Geometri baru (Andrea 11 Des 02:36 WIB): sheet full-bleed
    // (kiri/kanan/bawah menempel tepi layar) + footer Pesan
    // permanen di paling bawah — jadi jarak bawah yang dipakai
    // adalah tinggi footer, bukan jarak bawah sheet.
    const visible = full.offsetTop;
    const footerH = footerHeightRef.current || 96;
    const collapsed = Math.max(0, el.scrollHeight - visible - footerH + 2);
    sheetCollapsedRef.current = collapsed;
    return collapsed;
  }
  function sheetSnap(expanded, animate = true) {
    setSheetExpanded(expanded);
    sheetSetOffset(expanded ? 0 : sheetCollapsedRef.current, animate);
  }
  // Ukur ulang offset ringkasan setiap kali isi sheet berubah
  // (voucher dipakai, cara bayar dibuka, kategori diganti, dsb.)
  // dan saat langkah 4 pertama tampil — supaya snap selalu tepat.
  // useLayoutEffect (bukan useEffect) supaya offset ringkas sudah
  // terpasang SEBELUM cat pertama: sheet tidak sempat berkedip
  // terbuka penuh saat masuk langkah 4. Sengaja TIDAK bergantung
  // pada sheetExpanded: sheetSnap() yang mengatur animasi saat
  // mode berganti; efek ini hanya menjaga offset tetap benar
  // saat ukuran isi berubah (via ResizeObserver).
  useLayoutEffect(() => {
    if (step !== 4) return;
    const el = sheetRef.current;
    if (!el) return;
    // Jangan ganggu seretan yang sedang berjalan: pengukur ulang
    // di tengah drag akan menarik sheet kembali ke posisi snap
    // dan terasa patah-patah (temuan cek HP 11 Des 02:07 WIB —
    // toolbar iOS yang muncul/hilang mengubah dvh/safe-area).
    const apply = () => {
      if (sheetDragRef.current) return;
      sheetSetOffset(sheetExpandedRef.current ? 0 : sheetMeasure(), false);
    };
    // Tinggi footer Pesan permanen: dipakai sheetMeasure sebagai
    // jarak bawah + padding-bottom sheet (supaya isi tidak tertutup
    // footer saat digulir sampai bawah).
    const updateFooter = () => {
      const f = footerRef.current;
      if (!f) return;
      const h = f.offsetHeight || 96;
      footerHeightRef.current = h;
      el.style.setProperty("--qo-footer-h", `${h}px`);
    };
    updateFooter();
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    const fro = new ResizeObserver(() => { updateFooter(); apply(); });
    if (footerRef.current) fro.observe(footerRef.current);

    // Ukur ulang juga saat viewport berubah (toolbar Safari muncul/
    // hilang mengubah 100dvh dan safe-area, tapi TIDAK mengubah
    // ukuran sheet — ResizeObserver saja tidak menangkapnya).
    window.addEventListener("resize", apply);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", apply);
    return () => {
      ro.disconnect();
      fro.disconnect();
      window.removeEventListener("resize", apply);
      vv?.removeEventListener("resize", apply);
    };
  }, [step]);

  // Pemberhentian / multi-stop (Andrea 11 Des 03:38 WIB): maks 5,
  // tiap stop { text, place } seperti jemput/tujuan (place =
  // { label, short, lat, lon } atau null bila belum dipilih).
  // initialStops (dari "Pesan lagi") sudah terisi sejak awal.
  // HARUS di atas efek ukur kartu alamat: efek itu memakai
  // stops.length di array dependensi, dan membaca `stops` sebelum
  // baris ini dieksekusi melempar ReferenceError (TDZ) di setiap
  // render — itu yang mematikan /pesan-cepat di ea84f2c.
  const [stops, setStops] = useState(() =>
    (Array.isArray(initialStops) ? initialStops : [])
      .filter((s) => s && s.label && Number.isFinite(s.lat) && Number.isFinite(s.lon))
      .slice(0, 5)
      .map((s) => ({
        text: s.label,
        place: { label: s.label, short: s.label, lat: s.lat, lon: s.lon },
      })),
  );

  // Ukur tinggi kartu alamat (berubah bila ada pemberhentian) ->
  // --qo-addr-h di stage; tombol Gelap di peta memakai var ini.
  useEffect(() => {
    if (step !== 4) return;
    const card = addrCardRef.current;
    if (!card) return;
    const applyAddrH = () => {
      const h = card.offsetHeight || 0;
      if (h > 0) card.closest(".qo-uber")?.style.setProperty("--qo-addr-h", `${h}px`);
    };
    applyAddrH();
    const aro = new ResizeObserver(applyAddrH);
    aro.observe(card);
    return () => aro.disconnect();
  }, [step, stops.length]);
  function sheetHandlePointerDown(e) {
    sheetDragRef.current = { startY: e.clientY, startOffset: sheetExpandedRef.current ? 0 : sheetCollapsedRef.current, dy: 0, lastY: e.clientY, lastT: performance.now(), velocity: 0, pointerId: e.pointerId };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
  }
  function sheetHandlePointerMove(e) {
    const d = sheetDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT);
    d.velocity = (e.clientY - d.lastY) / dt; // px/ms, + = ke bawah
    d.lastY = e.clientY;
    d.lastT = now;
    d.dy = e.clientY - d.startY;
    const next = Math.max(0, Math.min(sheetCollapsedRef.current, d.startOffset + d.dy));
    sheetSetOffset(next, false);
  }
  function sheetHandlePointerUp(e) {
    const d = sheetDragRef.current;
    sheetDragRef.current = null;
    if (!d) return;
    // Jentik cepat mengalahkan jarak: ke atas cepat = buka,
    // ke bawah cepat = tutup. Tanpa jentikan, ambil sisi terdekat
    // dari posisi lepas (ambang 50px dari posisi awal).
    if (d.velocity < -0.35) return sheetSnap(true);
    if (d.velocity > 0.35) return sheetSnap(false);
    if (d.dy < -50) return sheetSnap(true);
    if (d.dy > 50) return sheetSnap(false);
    if (Math.abs(d.dy) < 8) return sheetSnap(!sheetExpandedRef.current);
    const collapsed = sheetCollapsedRef.current;
    const current = Math.max(0, Math.min(collapsed, d.startOffset + d.dy));
    sheetSnap(current < collapsed / 2);
  }
  // Bila chip "Sekarang" ditekan dari langkah 1, "Lanjut"/"Kembali" di
  // langkah 3 kembali ke langkah 1 (bukan maju ke langkah 4).
  const [returnStep, setReturnStep] = useState(null);
  const [pickup, setPickup] = useState(hasInitialRoute ? initialRoute.pickup.label : "");
  const [dest, setDest] = useState(hasInitialDest ? initialRoute.dest.label : "");
  const [pickupPlace, setPickupPlace] = useState(hasInitialRoute
    ? { label: initialRoute.pickup.label, short: initialRoute.pickup.label, lat: initialRoute.pickup.lat, lon: initialRoute.pickup.lon }
    : null);
  const [destPlace, setDestPlace] = useState(hasInitialDest
    ? { label: initialRoute.dest.label, short: initialRoute.dest.label, lat: initialRoute.dest.lat, lon: initialRoute.dest.lon }
    : null);
  const stopInputRefs = useRef([]);
  const addrCardRef = useRef(null);
  // Rute terikat kunci waypoint titik SAAT INI (inspeksi #8):
  // hasil rute lama (jarak + garis peta) hanya berlaku bila
  // kuncinya sama dengan titik jemput/stop/tujuan sekarang.
  // Begitu titik berubah — termasuk akuratkan lokasi — render
  // yang sama langsung menganggap rute belum terhitung, tanpa
  // menunggu efek, jadi jarak/garis lama tidak pernah tampil
  // atau terkirim untuk titik baru.
  const [route, setRoute] = useState(null); // { key, geometry } | null
  const [auto, setAuto] = useState({ status: "idle", key: "", km: null, minutes: null });
  // Jemput sudah ditentukan bukan oleh GPS otomatis (Pesan lagi,
  // cache Beranda, pilihan manual/peta/alamat tersimpan, atau
  // akuratkan lokasi): GPS otomatis yang sedang berjalan tidak
  // boleh menimpanya (inspeksi #9).
  const pickupTouchedRef = useRef(hasInitialRoute);
  // Titik rute lengkap: jemput -> pemberhentian -> tujuan. Stop
  // yang belum terpetakan membuat rute BELUM lengkap (bukan
  // diabaikan diam-diam): kunci ikut memuat stop kosong, jadi
  // menambah/mengubah/menghapus stop langsung membatalkan rute
  // lama. Kunci berubah hanya bila koordinat/kelengkapan berubah
  // (mengetik teks stop tanpa memilih titik tetap membatalkan
  // karena place-nya kosong).
  const waypointPlaces = useMemo(() => {
    if (!pickupPlace || !destPlace || stops.some((st) => !st.place)) return null;
    return [pickupPlace, ...stops.map((st) => st.place), destPlace];
  }, [pickupPlace, destPlace, stops]);
  const waypointKey = [
    pickupPlace ? `${pickupPlace.lat},${pickupPlace.lon}` : "-",
    ...stops.map((st) => (st.place ? `${st.place.lat},${st.place.lon}` : "kosong")),
    destPlace ? `${destPlace.lat},${destPlace.lon}` : "-",
  ].join("|");
  // Status rute untuk titik SAAT INI: hasil berkunci lama tidak
  // dihitung; titik lengkap yang hasilnya belum datang = sedang
  // menghitung (jujur), titik belum lengkap = idle.
  const routeStatus = auto.key === waypointKey
    ? auto.status
    : waypointPlaces
      ? "loading"
      : "idle";
  const routeOk = routeStatus === "ok" && auto.km != null;
  // Jarak HANYA dari rute titik saat ini yang berhasil; selain
  // itu null — tidak ada lagi jarak contoh 5 km yang menyamar
  // sebagai jarak/tarif asli (inspeksi #8).
  const km = routeOk ? auto.km : null;
  const routeKm = km;
  const routeMinutes = routeOk ? auto.minutes : null;
  const routeGeometry = route && route.key === waypointKey ? route.geometry : null;
  const [svcId, setSvcId] = useState(initialSvcId);
  const [category, setCategory] = useState("all");
  const [pay, setPay] = useState("Tunai");
  const [payOpen, setPayOpen] = useState(false);
  // "Pilih dari peta" membuka pemilih titik di peta sebagai overlay
  // layar penuh (langkah 1 tidak lagi punya peta inline): "pickup" |
  // "dest" | null. Di dalam overlay, ketukan di peta memilih titik itu.
  const [mapPicker, setMapPicker] = useState(null);
  const [locating, setLocating] = useState(false);
  // Akuratkan lokasi (Andrea 11 Des 19:09 WIB): hasil GPS presisi
  // terakhir { lat, lon, accuracy } — lingkaran radius + keterangan
  // "Akurasi ±X m" hanya tampil selama titik jemput masih titik itu.
  const [gpsInfo, setGpsInfo] = useState(null);
  // Kunci i18n pesan gagal akuratkan lokasi (izin ditolak dll.).
  const [locateError, setLocateError] = useState(null);
  // Titik fokus kamera peta langkah 4 setelah akuratkan lokasi.
  const [focusPoint, setFocusPoint] = useState(null);
  const pickupInputRef = useRef(null);
  const destInputRef = useRef(null);
  const [focusTarget, setFocusTarget] = useState(null);

  // Langkah 2 — untuk siapa (dialog penumpang).
  const [who, setWho] = useState("me");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  // Dialog penumpang dibuka dari chip (overlay) atau sebagai langkah 2.
  const [riderOverlay, setRiderOverlay] = useState(false);
  // Bottom sheet pilih jadwal ala Gojek — dibuka dari ikon kalender
  // di footer langkah 4 (Andrea 11 Des 03:18 WIB).
  const [schedSheetOpen, setSchedSheetOpen] = useState(false);
  // Langkah 3 — kapan dijemput.
  const [when, setWhen] = useState("now");
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("");
  // "pickup" = jam yang dipilih adalah jam jemput; "dropoff" = jam tiba
  // (jam jemput = jam tiba − durasi rute). Hanya bila durasi diketahui.
  const [schedMode, setSchedMode] = useState("pickup");
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  // Pemilih bulan/tahun di dalam kartu kalender: null | "month" | "year".
  const [calPicker, setCalPicker] = useState(null);
  // Langkah 4 — detail layanan.
  const [weightKg, setWeightKg] = useState("");
  const [storeName, setStoreName] = useState("");
  const [shoppingList, setShoppingList] = useState("");
  const [goodsEstimate, setGoodsEstimate] = useState("");
  // Langkah 4 — T-Food: merchant + keranjang menu (menu_id -> jumlah).
  const [foodMerchants, setFoodMerchants] = useState(null); // null = belum dimuat
  const [foodLoadFailed, setFoodLoadFailed] = useState(false);
  const [foodLoading, setFoodLoading] = useState(false);
  // Catatan kesegaran T-Food (warung tutup/menu habis/harga berubah
  // sesudah muat ulang) — ditampilkan jujur, bukan diam-diam.
  const [foodFreshNote, setFoodFreshNote] = useState("");
  const foodSeqRef = useRef(0);
  const foodMerchantIdRef = useRef("");
  const foodCartRef = useRef({});
  const foodMerchantsRef = useRef(null);
  const [foodMerchantId, setFoodMerchantId] = useState("");
  const [foodCart, setFoodCart] = useState({});
  // Catatan untuk warung (Batch C, opsional maks 200 karakter) —
  // dikirim sebagai food_order.note; server memvalidasi ulang.
  const [foodNote, setFoodNote] = useState("");
  // Ulasan warung terpilih (Batch F Fase 3): daftar dimuat saat
  // pelanggan membuka "Lihat ulasan"; rata-rata + jumlah sudah ikut
  // daftar warung (rating_avg/rating_count, null/0 = belum ada).
  const [foodReviewsOpen, setFoodReviewsOpen] = useState(false);
  const [foodReviews, setFoodReviews] = useState(null); // null = belum dimuat
  // Status pengiriman order.
  const [err, setErr] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [sessionKnown, setSessionKnown] = useState(null); // true/false/null(belum dicek)
  const [sessionUser, setSessionUser] = useState(null);
  const [scheduledOrder, setScheduledOrder] = useState(null);
  // Idempotency (Paket B #4): satu UUID per niat order, tetap sama
  // selama sidik jari niat tidak berubah (termasuk sesudah dispatch
  // gagal / respons hilang), baru bila rute/layanan/isi berubah
  // berarti. createdOrder mengunci tombol Pesan sesudah order
  // tercipta — form pesan ulang tidak ditampilkan lagi, yang tampil
  // keadaan order yang sudah ada (panel di bawah).
  const idemRef = useRef(null);
  const submitLockRef = useRef(false);
  const [createdOrder, setCreatedOrder] = useState(null);
  const [searchingOrder, setSearchingOrder] = useState(null); // layar mencari driver pola video
  const [retryingDispatch, setRetryingDispatch] = useState(false);
  // Alamat tersimpan untuk saran langkah 1 (hanya bila ada sesi).
  const [savedPlaces, setSavedPlaces] = useState([]);

  // Muat alamat tersimpan sekali saat wizard dibuka — HANYA bila ada
  // sesi lokal. Tanpa sesi: tidak ada pemanggilan API sama sekali.
  useEffect(() => {
    if (!getSession()) return;
    let cancelled = false;
    fetchSavedPlaces().then((r) => {
      if (cancelled) return;
      if (r.status === "ok") {
        setSavedPlaces(
          r.places.filter((p) => typeof p.lat === "number" && typeof p.lng === "number")
        );
      }
      // Gagal/503/401: diam saja, saran TomTom tetap jalan.
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cat = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];
  const visibleServices = groupIds
    ? groupIds.map((id) => SERVICES.find((s) => s.id === id)).filter(Boolean)
    : cat.kinds
      ? SERVICES.filter((s) => cat.kinds.includes(s.kind))
      : SERVICES;
  // Bila kategori diganti dan layanan terpilih tidak ada di kategori
  // itu, pindah otomatis ke layanan pertama di kategori tersebut.
  // (Hanya tanpa initialService — kelompok ubin tidak punya kategori.)
  useEffect(() => {
    if (groupIds) return;
    // Pindah ke layanan aktif pertama bila pilihan sekarang tidak
    // tampil di kategori ini atau Coming Soon (selain T-Bike/T-Car),
    // supaya wizard tidak terkunci di layanan yang belum bisa dipesan.
    const current = visibleServices.find((s) => s.id === svcId);
    if (!current || current.comingSoon) {
      const firstActive = visibleServices.find((s) => !s.comingSoon);
      setSvcId((firstActive || visibleServices[0]).id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);
  const svc = SERVICES.find((s) => s.id === svcId) || SERVICES[1];
  // Quote tarif server untuk semua layanan yang tampil pada jarak
  // rute saat ini (dibulatkan 0,1 km — sama dengan distance_km yang
  // dikirim saat order, jadi total tampil = total ditagih). Cache
  // fare-quote-client membuat ganti layanan/jarak yang pernah
  // di-quote tampil seketika; selama quote jarak ini belum datang,
  // total null dan harga tidak ditampilkan (bukan angka lama).
  const quoteKm = km == null ? null : Math.round(km * 10) / 10;
  const quoteItems = quoteKm == null
    ? []
    : [...new Set([...visibleServices.map((s) => s.id), svcId])]
        .map((id) => ({ service: id, km: quoteKm }));
  const { quotes: fareQuotes, error: fareQuoteError } = useFareQuotes(quoteItems);
  const svcQuote = quoteKm == null ? null : fareQuotes.get(quoteKey(svcId, quoteKm));
  const total = svcQuote?.available ? svcQuote.total : null;
  // ---- T-Food: merchant + keranjang (turunan dari state di atas) ----
  // foodSubtotal = total harga makanan saja (tanpa ongkir/biaya jasa).
  // Voucher dinilai dari ongkir (total) saja, BUKAN dari harga makanan.
  const isFood = svcId === "tfood";
  const foodMerchant = isFood
    ? (foodMerchants || []).find((m) => m.id === foodMerchantId) || null
    : null;
  // Kontrak publik Batch B: API hanya mengirim merchant yang sedang
  // buka efektif (buka: true) + menu aktif & tersedia, terurut
  // kategori lalu urutan — urutan server dipertahankan apa adanya
  // (tidak di-sort ulang di klien). Menu tersedia=false / aktif=false
  // tidak seharusnya datang; bila datang, perlakukan sebagai habis:
  // tampil nonaktif dan tidak masuk keranjang/subtotal.
  const foodMenus = foodMerchant?.menus || [];
  const foodMenuHabis = (m) => m.tersedia === false || m.aktif === false;
  const foodCartItems = foodMenus
    .filter((m) => (foodCart[m.id] || 0) > 0 && !foodMenuHabis(m))
    .map((m) => ({ menu_id: m.id, nama: m.nama, harga: m.harga, qty: foodCart[m.id] }));
  const foodSubtotal = foodCartItems.reduce((s, it) => s + it.harga * it.qty, 0);
  // Promo mandiri warung (Batch F Fase 2): daftar publik hanya promo
  // yang sedang berlaku; promo TERBAIK yang memenuhi min belanja
  // diterapkan otomatis (pelanggan tidak memilih) dengan rumus yang
  // sama persis dengan server (tinulung-merchant-promo.js murni).
  // Pratinjau ini dikirim sebagai merchant_promo_id + diskon yang
  // dilihat pelanggan; server menghitung ulang dan menolak 409
  // PROMO_UNAVAILABLE bila promo/diskonnya berubah — harga tidak
  // berubah diam-diam.
  const foodPromos = Array.isArray(foodMerchant?.promos) ? foodMerchant.promos : [];
  const foodPromoBest = isFood && foodSubtotal > 0
    ? pickBestMerchantPromo(foodPromos, foodSubtotal)
    : null;
  const foodPromoDiscount = foodPromoBest?.discount || 0;
  // Jalur A #2: pickup T-Food adalah titik warung, bukan titik
  // jemput pilihan pelanggan (server memaksa koordinat merchant
  // dan menilai jarak dari sana). Begitu warung dipilih, titik
  // jemput + labelnya diganti alamat warung supaya rute/ongkir
  // yang tampil sama dengan yang dinilai server; pemberhentian
  // tambahan dikosongkan (order makanan antar langsung).
  const foodMerchantLat = foodMerchant?.latitude == null ? null : Number(foodMerchant.latitude);
  const foodMerchantLng = foodMerchant?.longitude == null ? null : Number(foodMerchant.longitude);
  useEffect(() => {
    if (!isFood || !foodMerchant) return;
    if (!Number.isFinite(foodMerchantLat) || !Number.isFinite(foodMerchantLng)) return;
    if (
      pickupPlace &&
      Math.abs(pickupPlace.lat - foodMerchantLat) < 1e-9 &&
      Math.abs(pickupPlace.lon - foodMerchantLng) < 1e-9
    ) {
      return;
    }
    const label = String(foodMerchant.alamat || "").trim() || foodMerchant.nama || "";
    pickupTouchedRef.current = true;
    setPickup(label);
    setPickupPlace({ label, short: label, lat: foodMerchantLat, lon: foodMerchantLng });
    setStops([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFood, foodMerchant?.id, foodMerchantLat, foodMerchantLng]);
  // Petunjuk min belanja terdekat bila belum ada promo yang berlaku
  // untuk keranjang ini (syaratnya tetap terlihat di badge).
  const foodPromoMinHint = !foodPromoBest && foodSubtotal > 0
    ? foodPromos
        .filter((pr) => Number(pr.min_belanja) > foodSubtotal)
        .sort((a, b) => Number(a.min_belanja) - Number(b.min_belanja))[0] || null
    : null;
  // Kesegaran T-Food (inspeksi #26): daftar warung/menu dimuat
  // ulang tiap langkah 4 T-Food dibuka, saat warung dipilih, dan
  // sebelum submit — bukan sekali seumur wizard. API publik hanya
  // mengirim warung yang sedang buka + menu aktif/tersedia, jadi
  // warung yang tutup / menu yang habis sesudah muat sebelumnya
  // terdeteksi dari daftar segar ini dan diberitahukan jujur
  // (pilihan/keranjang dibersihkan, bukan diam-diam diganti).
  // Mengembalikan { ok, merchants, problem } — problem = pesan
  // yang harus menghentikan submit sekali ini supaya pelanggan
  // melihat keadaan barunya dulu.
  async function reloadFoodMerchants() {
    const seq = ++foodSeqRef.current;
    setFoodLoading(true);
    const r = await apiFetch("/food/merchants").catch(() => null);
    if (foodSeqRef.current !== seq) return { ok: false, stale: true };
    setFoodLoading(false);
    if (!r || !r.ok || !Array.isArray(r.data?.merchants)) {
      setFoodLoadFailed(true);
      if (foodMerchantsRef.current == null) setFoodMerchants([]);
      return { ok: false };
    }
    const merchants = r.data.merchants;
    const selectedId = foodMerchantIdRef.current;
    const cart = foodCartRef.current || {};
    const notes = [];
    let problem = null;
    if (selectedId) {
      const fresh = merchants.find((m) => m.id === selectedId) || null;
      if (!fresh) {
        // Warung terpilih sudah tutup/tidak tampil lagi.
        setFoodMerchantId("");
        foodMerchantIdRef.current = "";
        setFoodCart({});
        foodCartRef.current = {};
        setFoodReviewsOpen(false);
        setFoodReviews(null);
        notes.push(t("order.foodMerchantClosedSelected"));
        problem = t("order.foodMerchantClosedSelected");
      } else {
        const freshMenus = new Map((fresh.menus || []).map((m) => [m.id, m]));
        const oldMerchant = (foodMerchantsRef.current || []).find((m) => m.id === selectedId);
        const oldMenus = new Map(((oldMerchant && oldMerchant.menus) || []).map((m) => [m.id, m]));
        const kept = {};
        let removed = false;
        let priceChanged = false;
        Object.entries(cart).forEach(([menuId, qty]) => {
          const menu = freshMenus.get(menuId);
          if (!menu || menu.tersedia === false || menu.aktif === false) {
            removed = true;
            return;
          }
          kept[menuId] = Math.min(99, qty);
          const old = oldMenus.get(menuId);
          if (old && Number(old.harga) !== Number(menu.harga)) priceChanged = true;
        });
        if (removed) {
          setFoodCart(kept);
          foodCartRef.current = kept;
          notes.push(t("order.foodMenuGoneCart"));
          problem = t("order.foodMenuGoneCart");
        }
        if (priceChanged) {
          notes.push(t("order.foodPriceChanged"));
          if (!problem) problem = t("order.foodPriceChanged");
        }
        // Promo warung berubah (id/diskon terbaik untuk keranjang
        // yang sama) juga menghentikan submit sekali ini.
        const subtotalOf = (menus) => Object.entries(cart).reduce((sum, [menuId, qty]) => {
          const menu = menus.get(menuId);
          return menu ? sum + Number(menu.harga) * qty : sum;
        }, 0);
        const oldBest = oldMerchant ? pickBestMerchantPromo(oldMerchant.promos || [], subtotalOf(oldMenus)) : null;
        const freshBest = pickBestMerchantPromo(fresh.promos || [], subtotalOf(freshMenus));
        if ((oldBest?.promo?.id || null) !== (freshBest?.promo?.id || null)
          || (oldBest?.discount || 0) !== (freshBest?.discount || 0)) {
          if (!notes.includes(t("order.foodPriceChanged"))) notes.push(t("order.foodPriceChanged"));
          if (!problem) problem = t("order.foodPriceChanged");
        }
      }
    }
    foodMerchantsRef.current = merchants;
    setFoodMerchants(merchants);
    setFoodLoadFailed(false);
    if (notes.length > 0) setFoodFreshNote(notes.join(" "));
    return { ok: true, merchants, problem };
  }
  // Ref cermin state untuk rekonsiliasi muat ulang di atas.
  useEffect(() => { foodMerchantIdRef.current = foodMerchantId; }, [foodMerchantId]);
  useEffect(() => { foodCartRef.current = foodCart; }, [foodCart]);
  useEffect(() => { foodMerchantsRef.current = foodMerchants; }, [foodMerchants]);
  // Muat ulang saat langkah/layanan T-Food dibuka (termasuk
  // kembali ke langkah 4 sesudah mengubah alamat/jadwal).
  useEffect(() => {
    if (step !== 4 || svcId !== "tfood") return;
    reloadFoodMerchants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, svcId]);
  // ---- Voucher (10 Des 2026): penerapan diskon di checkout ----
  // promoId = voucher yang dipilih pelanggan (dari sheet voucher di
  // langkah 4 atau ?promo= dari halaman Promo). Potongan dihitung
  // klien HANYA untuk tampilan (harga dicoret); server menghitung
  // ulang + menegakkan S&K saat order dibuat — angka klien tidak
  // pernah dipercaya. State voucher HARUS dideklarasikan SEBELUM
  // efek pelepas otomatis di bawah: array dependensi efek itu
  // membaca promoId saat render, jadi deklarasi yang terlambat
  // menimbulkan ReferenceError TDZ dan /pesan-cepat 500.
  const [promoId, setPromoId] = useState(
    initialPromo && findPromo(initialPromo) ? initialPromo : null,
  );
  const [promoSheetOpen, setPromoSheetOpen] = useState(false);
  // Hasil POST /promos/validate untuk layanan + jarak saat ini
  // (null = belum dicek; { error } = cek gagal -> sheet memakai
  // pencocokan layanan di klien saja, server memutuskan final
  // saat order dibuat).
  const [promoCheck, setPromoCheck] = useState(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const promoCheckSeqRef = useRef(0);
  const [promoNote, setPromoNote] = useState("");
  const appliedPromo = promoId ? findPromo(promoId) : null;
  const promoAppliesNow = Boolean(
    appliedPromo
      && total != null
      && promoAppliesToService(appliedPromo, svcId)
      && promoMeetsMinOrder(appliedPromo, total),
  );
  const { discount: promoDiscount, totalAfter: discountedTotal } = promoAppliesNow
    ? calculateDiscount(appliedPromo, total)
    : { discount: 0, totalAfter: total };
  // Harga yang TAMPIL ke pelanggan sudah termasuk biaya jasa aplikasi
  // (Rp2.000 flat, keputusan Andrea 11 Des 2026). total /
  // discountedTotal di atas tetap tarif perjalanan — dipakai hitung
  // voucher (minimal order + diskon) dan JANGAN diubah.
  // T-Food: total pelanggan = ongkir (+ diskon voucher bila ada) +
  // biaya jasa aplikasi + total harga makanan.
  // Total tombol Pesan memakai makanan SESUDAH diskon warung;
  // voucher ongkir tetap dinilai dari ongkir saja dan bisa digabung.
  const foodExtra = isFood ? foodSubtotal - foodPromoDiscount : 0;
  // Perkiraan harga barang T-Mart/T-Shop (inspeksi #24): angka
  // besar tombol Pesan memasukkannya, sama dengan yang ditahan
  // dari Saldo (ongkir + biaya jasa + perkiraan barang).
  const goodsExtra = svc.shopping && goodsEstimate !== "" && Number.isFinite(Number(goodsEstimate))
    ? Math.max(0, Math.round(Number(goodsEstimate)))
    : 0;
  const displayTotal = total == null ? null : total + APP_FEE + foodExtra + goodsExtra;
  const displayDiscountedTotal = discountedTotal == null
    ? null
    : discountedTotal + APP_FEE + foodExtra + goodsExtra;
  // Jumlah voucher yang berlaku untuk layanan terpilih DAN memenuhi
  // minimal order pada tarif saat ini (pill voucher).
  const applicablePromos = total == null ? [] : PROMOS.filter(
    (p) => promoAppliesToService(p, svcId) && promoMeetsMinOrder(p, total),
  );
  const applicablePromoCount = applicablePromos.length;
  // Total tombol Pesan persis yang dibayar/ditahan (biaya jasa +
  // diskon voucher ongkir + makanan T-Food + perkiraan barang
  // T-Mart/T-Shop). Null selama rute titik saat ini belum
  // berhasil — tombol terkunci, tidak ada tarif contoh.
  const bookTotal = promoAppliesNow ? displayDiscountedTotal : displayTotal;
  // Pratinjau poin seperti server (inspeksi #23): dasar poin =
  // ongkir sesudah diskon + biaya jasa SAJA. Harga makanan
  // T-Food dan perkiraan barang tidak menghasilkan poin, jadi
  // tidak ikut dihitung di sini (dulu kelebihan janji).
  const pointsBase = total == null
    ? null
    : (promoAppliesNow ? discountedTotal : total) + APP_FEE;
  const bookPoints = pointsBase == null ? 0 : Math.floor(pointsBase / 1000);
  // Voucher dilepas otomatis bila layanan diganti ke yang tidak
  // berlaku untuk voucher itu, ATAU bila tarif berubah di bawah
  // minimal order voucher itu (mis. ganti layanan ke yang lebih
  // murah, atau jarak rute terhitung lebih pendek dari contoh) —
  // termasuk ?promo= yang tidak cocok dengan layanan awal.
  // Pelanggan diberi tahu lewat promoNote.
  useEffect(() => {
    if (!promoId) return;
    const p = findPromo(promoId);
    if (!p) return;
    if (!promoAppliesToService(p, svcId)) {
      setPromoId(null);
      setPromoNote(t("order.voucherReleasedService").replace("{title}", promoTitle(p)));
    } else if (total != null && !promoMeetsMinOrder(p, total)) {
      // total null = rute sedang dihitung/gagal: voucher JANGAN
      // dilepas hanya karena tarif sesaat belum diketahui.
      setPromoId(null);
      setPromoNote(t("order.voucherReleasedMin").replace("{min}", (p.minOrder || 0).toLocaleString(locale)).replace("{title}", promoTitle(p)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svcId, promoId, total]);
  // Tarif/jarak hanya ada setelah rute titik saat ini berhasil
  // (routeOk/km/routeKm/routeMinutes di atas, terikat kunci
  // waypoint) — selain itu status menghitung/gagal yang tampil.

  // Jemput diisi otomatis dari geolokasi perangkat bila diizinkan,
  // supaya jarak rute bisa dihitung tanpa menunggu ketikan manual.
  // Gagal/ditolak → diam saja, pengguna isi manual.
  useEffect(() => {
    // "Pesan lagi" sudah punya jemput: GPS otomatis tidak jalan
    // sama sekali (inspeksi #9 — dulu locateMe tetap berjalan dan
    // menimpa jemput Pesan lagi begitu hasilnya datang).
    if (hasInitialRoute) return undefined;
    let cancelled = false;
    // Titik presisi dari header Beranda (Andrea 19:27 WIB) dipakai
    // apa adanya supaya jemput wizard = lokasi yang tampil di
    // Beranda, bukan titik kedua yang berbeda. Cache ini juga
    // tidak ditimpa GPS otomatis sesudahnya.
    const cached = readPrecisePickup();
    if (cached) {
      pickupTouchedRef.current = true;
      setPickup(cached.street || cached.short);
      setPickupPlace(cached);
      return undefined;
    }
    setLocating(true);
    locateMe()
      .then((p) => {
        // Pilihan manual/peta/akuratkan lokasi selama GPS berjalan
        // menang: hasil GPS otomatis dibuang, bukan menimpa.
        if (!cancelled && p && !pickupTouchedRef.current) {
          setPickup(p.street || p.short);
          setPickupPlace(p);
        }
      })
      .finally(() => {
        if (!cancelled) setLocating(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Akuratkan lokasi jemput (Andrea 11 Des 19:09 WIB): tombol target
  // di peta langkah 4 + pemilih titik jemput, dan baris "Pakai lokasi
  // saya" langkah 1 — semuanya jalur yang sama. GPS akurasi tinggi
  // memperbarui titik jemput; rute/jarak/tarif terhitung ulang lewat
  // efek waypoint yang sudah ada. Gagal/izin ditolak: titik jemput
  // lama TIDAK diubah, pesan jujur ditampilkan. Mengembalikan true
  // bila berhasil (pemilih titik menutup dirinya seperti titik
  // dipilih dari ketukan peta).
  async function preciseLocate() {
    if (locating) return false;
    // Akuratkan lokasi adalah pilihan eksplisit pelanggan: GPS
    // otomatis yang masih berjalan tidak boleh menimpa hasilnya.
    pickupTouchedRef.current = true;
    setLocating(true);
    setLocateError(null);
    const res = await locatePrecise(t("order.myLocation"));
    setLocating(false);
    if (!res.place) {
      setLocateError(
        res.error === "denied"
          ? "order.locateDenied"
          : res.error === "unsupported"
            ? "order.locateUnsupported"
            : "order.locateFailed"
      );
      return false;
    }
    // Titik jemput baru: jarak/garis rute lama dibersihkan
    // seketika (kunci waypoint berubah + state rute dikosongkan),
    // tarif dihitung ulang dari rute titik presisi ini (#8).
    setRoute(null);
    setAuto({ status: "idle", key: "", km: null, minutes: null });
    setPickup(res.place.street || res.place.short);
    setPickupPlace(res.place);
    setGpsInfo({ lat: res.place.lat, lon: res.place.lon, accuracy: res.accuracy });
    // Di langkah 4 peta menggeser/zoom ke titik jemput presisi;
    // dari langkah 1/pemilih titik tidak (peta langkah 4 nanti tetap
    // menampilkan seluruh rute seperti biasa).
    if (step === 4) {
      setFocusPoint({ lat: res.place.lat, lon: res.place.lon, nonce: Date.now() });
    }
    return true;
  }
  function useMyLocation() {
    preciseLocate();
  }
  // Pesan gagal hilang sendiri setelah beberapa detik; keterangan
  // akurasi tetap selama titik jemput masih titik GPS itu.
  useEffect(() => {
    if (!locateError) return undefined;
    const timer = setTimeout(() => setLocateError(null), 8000);
    return () => clearTimeout(timer);
  }, [locateError]);
  // Akurasi hanya berlaku untuk titik jemput hasil GPS itu — begitu
  // jemput diganti manual/dari saran, lingkaran + keterangan hilang.
  const gpsForPickup = gpsInfo && pickupPlace
    && Math.abs(pickupPlace.lat - gpsInfo.lat) < 1e-9
    && Math.abs(pickupPlace.lon - gpsInfo.lon) < 1e-9
    ? gpsInfo
    : null;
  const accuracyCircle = gpsForPickup && gpsForPickup.accuracy > 0
    ? { lat: gpsForPickup.lat, lon: gpsForPickup.lon, radiusM: gpsForPickup.accuracy }
    : null;
  const accuracyText = (m) => (m >= 1000
    ? `${(m / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} km`
    : `${Math.max(1, Math.round(m)).toLocaleString(locale)} m`);
  // Chip status akuratkan lokasi: pesan gagal, atau "Akurasi ±X m"
  // asli dari GPS (+ peringatan bila > 100 m). variant: "map"
  // (melayang di bawah kartu alamat langkah 4), "picker" (di atas
  // petunjuk pemilih titik), "inline" (langkah 1).
  function renderLocateStatus(variant) {
    if (locateError) {
      return (
        <p className={`qo-locate-status qo-locate-status--${variant} qo-locate-status--error`} role="alert">
          {t(locateError)}
        </p>
      );
    }
    if (gpsForPickup && gpsForPickup.accuracy != null) {
      const poor = gpsForPickup.accuracy > 100;
      return (
        <p className={`qo-locate-status qo-locate-status--${variant}${poor ? " qo-locate-status--poor" : ""}`} role="status">
          {t(poor ? "order.accuracyPoor" : "order.accuracy").replace("{value}", accuracyText(gpsForPickup.accuracy))}
        </p>
      );
    }
    return null;
  }
  const locateProp = {
    state: locating ? "loading" : "idle",
    onClick: () => preciseLocate(),
    label: t("order.locatePrecise"),
  };

  // Jarak otomatis dari rute jalan (TomTom) begitu jemput, semua
  // pemberhentian, dan tujuan terpetakan. Hasil disimpan bersama
  // kunci waypoint-nya; titik berubah = kunci berubah = hasil
  // lama langsung tidak berlaku (routeStatus di atas), dan efek
  // ini menghitung ulang untuk titik yang baru. Gagal = status
  // "failed" berkunci sama — tombol Pesan tetap terkunci dengan
  // pesan jujur, tidak ada tarif contoh yang bisa terkirim (#8).
  useEffect(() => {
    if (!waypointPlaces) {
      setRoute(null);
      setAuto({ status: "idle", key: waypointKey, km: null, minutes: null });
      return undefined;
    }
    let cancelled = false;
    const key = waypointKey;
    setRoute(null);
    setAuto({ status: "loading", key, km: null, minutes: null });
    routeVia(waypointPlaces)
      .then((r) => {
        if (cancelled) return;
        if (!r) {
          setRoute(null);
          setAuto({ status: "failed", key, km: null, minutes: null });
          return;
        }
        setRoute({ key, geometry: r.geometry });
        setAuto({ status: "ok", key, km: r.km, minutes: r.minutes });
      })
      .catch(() => {
        if (!cancelled) {
          setRoute(null);
          setAuto({ status: "failed", key, km: null, minutes: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [waypointKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cek sesi pelanggan saat masuk langkah 4, supaya prompt "Masuk dulu"
  // tampil sebelum tombol pesan ditekan (bukan sesudah order gagal).
  // fetchMySession mengembalikan null bila belum masuk / sesi habis.
  useEffect(() => {
    if (step !== 4 || scheduledOrder) return;
    let cancelled = false;
    fetchMySession().then((user) => {
      if (!cancelled) {
        setSessionUser(user || null);
        setSessionKnown(Boolean(user));
        setNeedsLogin((prev) => (user ? false : prev));
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Memilih tujuan (dari saran/peta) saat jemput sudah terisi langsung
  // melompat ke langkah 4 (pilih layanan) — seperti Uber: memilih
  // tujuan langsung ke layar "Choose a ride". Hanya bila tujuannya
  // BARU dipilih (bukan saat kembali ke langkah 1 dengan data lama).
  // Alamat tersimpan: langkah 1 juga menampilkan alamat tersimpan
  // milik pengguna yang masuk, di atas saran TomTom (via props
  // `saved` AddressInput) — ketuk mengisi kolom + koordinatnya.
  // HANYA dipanggil bila ada sesi lokal (getSession): tanpa sesi,
  // API tidak dipanggil sama sekali dan saran tersimpan tidak tampil.
  // Bila API gagal/503, daftar diam-diam kosong — saran TomTom
  // tetap jalan normal. Hanya tempat yang punya koordinat yang
  // ditawarkan (tanpa lat/lng, kolom tidak bisa dipetakan).
  const prevDestRef = useRef(destPlace);
  useEffect(() => {
    if (step !== 1 || !pickupPlace || !destPlace) {
      prevDestRef.current = destPlace;
      return;
    }
    if (destPlace !== prevDestRef.current) {
      prevDestRef.current = destPlace;
      if (riderOverlay) return;
      const t = setTimeout(() => {
        setStep(4);
      }, 450);
      return () => clearTimeout(t);
    }
    prevDestRef.current = destPlace;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, pickupPlace, destPlace, riderOverlay]);

  // Fokus ke kolom yang diminta (dari chip callout "Dari/Ke" di peta
  // langkah 4) setelah kembali ke langkah 1.
  useEffect(() => {
    if (step === 1 && focusTarget) {
      const el = focusTarget === "pickup"
        ? pickupInputRef.current
        : focusTarget === "dest"
          ? destInputRef.current
          : focusTarget.startsWith("stop:")
            ? stopInputRefs.current[Number(focusTarget.slice(5))]
            : null;
      if (el) el.focus();
      setFocusTarget(null);
    }
  }, [step, focusTarget]);

  // Titik berubah lewat jalur mana pun: garis rute lama dibersihkan
  // seketika (kunci waypoint juga berubah, jadi jarak lama tidak
  // berlaku di render yang sama — inspeksi #8).
  function clearRoute() {
    setRoute(null);
    setAuto({ status: "idle", key: "", km: null, minutes: null });
  }
  function placePicked(which, place) {
    clearRoute();
    if (which === "pickup") {
      pickupTouchedRef.current = true;
      setPickup(place.short);
      setPickupPlace(place);
      // Setelah jemput dipilih, fokus pindah ke kolom tujuan (Uber).
      destInputRef.current?.focus();
    } else if (typeof which === "string" && which.startsWith("stop:")) {
      const i = Number(which.slice(5));
      setStops((prev) => prev.map((st, j) => (j === i ? { text: place.short, place } : st)));
    } else {
      setDest(place.short);
      setDestPlace(place);
    }
  }
  function textPicked(which, text) {
    clearRoute();
    if (which === "pickup") {
      pickupTouchedRef.current = true;
      setPickup(text);
      setPickupPlace(null);
    } else if (typeof which === "string" && which.startsWith("stop:")) {
      const i = Number(which.slice(5));
      setStops((prev) => prev.map((st, j) => (j === i ? { text, place: null } : st)));
    } else {
      setDest(text);
      setDestPlace(null);
    }
  }
  // Tambah pemberhentian kosong (maks 5) lalu buka langkah 1 dengan
  // fokus di kolom stop itu — pengisian alamat memakai mesin yang
  // sama dengan jemput/tujuan (saran TomTom / pilih dari peta).
  function addStop() {
    if (stops.length >= 5) return;
    clearRoute();
    const i = stops.length;
    setStops((prev) => [...prev, { text: "", place: null }]);
    setFocusTarget(`stop:${i}`);
    setStep(1);
  }
  function removeStop(i) {
    clearRoute();
    setStops((prev) => prev.filter((_, j) => j !== i));
  }

  // ---- Validasi per langkah ----
  // Langkah 1: "Lanjut" aktif hanya bila jemput & tujuan TERPETAKAN
  // (tempat terpilih dari saran/peta). Teks bebas tanpa koordinat tidak
  // cukup — jarak TomTom dan order butuh koordinat.
  const stopsReady = stops.every((st) => st.place);
  const step1Ready = Boolean(pickupPlace && destPlace && stopsReady);
  const step1Hint = !pickupPlace || !destPlace
    ? t("order.step1Hint")
    : !stopsReady
      ? t("order.stopsHint")
      : null;

  const guestDigits = guestPhone.replace(/\D/g, "");
  const step2Ready = who === "me" || (guestName.trim().length > 0 && guestDigits.length >= 9);
  const step2Hint = who === "other" && !step2Ready ? t("order.step2Hint") : null;

  const todayStr = useMemo(() => toDateInput(new Date()), []);
  const maxDateStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return toDateInput(d);
  }, []);
  const maxMonthStart = useMemo(() => {
    const d = new Date(`${maxDateStr}T00:00:00`);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }, [maxDateStr]);
  const thisMonthStart = useMemo(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }, []);
  // Gabungkan tanggal + jam pilihan menjadi JAM JEMPUT (Date lokal).
  // Mode "dropoff": tanggal+jam yang dipilih adalah jam TIBA, jadi jam
  // jemput = jam tiba − durasi rute. Null bila belum lengkap.
  function scheduledDateTime() {
    if (when !== "scheduled" || !schedDate || !schedTime) return null;
    const dt = new Date(`${schedDate}T${schedTime}:00`);
    if (Number.isNaN(dt.getTime())) return null;
    if (schedMode === "dropoff") {
      // Tanpa durasi rute titik saat ini, jam jemput tidak bisa
      // dihitung — null (belum siap), bukan jam tiba yang
      // menyamar jadi jam jemput.
      if (!routeMinutes) return null;
      // Lintas tengah malam (inspeksi #28): tiba besok 00:05
      // dengan durasi 60 menit = jemput hari ini 23:05. Hitungan
      // epoch ini benar; yang dulu lolos adalah jemput negatif /
      // malam sebelumnya yang sudah lewat — itu ditolak
      // step3Ready + penyaring slot di bawah.
      return new Date(dt.getTime() - routeMinutes * 60000);
    }
    return dt;
  }
  // Jam tiba (hanya mode "dropoff") untuk ditampilkan di ringkasan.
  function scheduledArrival() {
    if (when !== "scheduled" || schedMode !== "dropoff" || !schedDate || !schedTime) return null;
    const dt = new Date(`${schedDate}T${schedTime}:00`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const schedDt = scheduledDateTime();
  const schedArrivalDt = scheduledArrival();
  // Jam sampai dari data asli: acuan berangkat (sekarang, atau jam
  // jemput terjadwal schedDt) + durasi rute TomTom routeMinutes
  // (travelTimeInSeconds). Menit jemput tidak dikarang.
  const arriveClock = routeMinutes
    ? (() => {
      const base = when === "scheduled" && schedDt ? schedDt : new Date(nowTick);
      const d = new Date(base.getTime() + routeMinutes * 60000);
      return `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
    })()
    : null;
  // Siap hanya bila JAM JEMPUT (bukan jam tiba) masih di masa
  // depan dan tidak lebih dari 30 hari ke depan. Jemput boleh
  // jatuh di hari sebelum tanggal tiba (lintas tengah malam)
  // asalkan belum lewat; jemput yang sudah lewat tidak pernah
  // lolos, termasuk tiba dini hari ini dengan durasi panjang.
  const step3Ready = when === "now" || Boolean(
    schedDt && schedDt > new Date()
    && schedDt.getTime() <= Date.now() + 30 * 24 * 60 * 60000
    && schedDate >= todayStr && schedDate <= maxDateStr
    && (schedMode === "pickup" || routeMinutes)
  );
  const step3Hint = when === "scheduled" && !step3Ready
    ? (schedMode === "dropoff" && !routeMinutes
      ? t("order.step3HintArrival")
      : schedMode === "dropoff" && schedDt && schedDt <= new Date()
        ? t("order.step3HintPickupPast")
        : t("order.step3Hint"))
    : null;

  // Slot jam 10 menitan (ala Uber): "Sekarang" paling atas, lalu slot
  // mulai ~40 menit dari sekarang (hari ini) sampai 23:50; untuk tanggal
  // besok/lusa mulai 00:00. Mode "tiba": mulai dari durasi + 20 menit
  // supaya jam jemputnya masih di masa depan.
  function timeSlots() {
    const dateStr = schedDate || todayStr;
    const isToday = dateStr === todayStr;
    const now = new Date();
    let startMin = 0;
    if (isToday) {
      const buffer = schedMode === "dropoff" && routeMinutes ? routeMinutes + 20 : 40;
      const base = now.getTime() + buffer * 60000;
      const d = new Date(base);
      // Buffer bisa melewati tengah malam: slot hari ini habis.
      startMin = toDateInput(d) === dateStr
        ? Math.ceil((d.getHours() * 60 + d.getMinutes()) / 10) * 10
        : 24 * 60;
    }
    const slots = [];
    for (let m = startMin; m <= 23 * 60 + 50; m += 10) {
      const hhmm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      // Saring slot yang jam JEMPUTNYA sudah lewat (inspeksi #28):
      // tiba besok 00:05 durasi 60 menit = jemput hari ini 23:05 —
      // hanya ditawarkan bila 23:05 itu masih di masa depan.
      const slotDt = new Date(`${dateStr}T${hhmm}:00`);
      const pickupDt = schedMode === "dropoff" && routeMinutes
        ? new Date(slotDt.getTime() - routeMinutes * 60000)
        : slotDt;
      if (pickupDt <= now) continue;
      slots.push(hhmm);
    }
    return slots;
  }

  // Kalender: sel-sel tanggal bulan yang ditampilkan (mulai Minggu,
  // seperti kalender Uber).
  function calCells() {
    const y = calMonth.getFullYear();
    const m = calMonth.getMonth();
    const offset = new Date(y, m, 1).getDay();
    const daysIn = new Date(y, m + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < offset; i++) cells.push(null);
    for (let d = 1; d <= daysIn; d++) cells.push(new Date(y, m, d));
    return cells;
  }
  function dateLabel(dateStr) {
    if (!dateStr) return t("order.pickDate");
    if (dateStr === todayStr) return t("order.today");
    return new Date(`${dateStr}T00:00:00`).toLocaleDateString(locale, {
      weekday: "short", day: "numeric", month: "short", year: "numeric",
    });
  }

  // Validasi akhir di langkah 4 (sebelum POST order).
  function validateStep4() {
    if (svc.comingSoon) return t("order.valSoon");
    if (!step1Ready) return stopsReady ? t("order.valRoute") : t("order.stopsHint");
    // Rute titik saat ini wajib berhasil (inspeksi #8): order
    // tidak pernah terkirim dengan jarak lama/contoh.
    if (!routeOk) {
      return routeStatus === "failed" ? t("order.valRouteFailed") : t("order.valRouteLoading");
    }
    // Total fare-quote server wajib sudah datang sebelum order
    // dikirim — pelanggan tidak memesan tanpa melihat harga yang
    // sama dengan yang ditagih.
    if (total == null) {
      return fareQuoteError ? t("order.fareQuoteFailed") : t("order.fareQuoteLoading");
    }
    if (svc.maxDistanceKm != null && km > svc.maxDistanceKm) {
      return t("order.valDistance").replace("{max}", String(svc.maxDistanceKm));
    }
    if (svcId === "dhemat") {
      const w = Number(weightKg);
      if (!weightKg || !Number.isFinite(w) || w <= 0) return t("order.valDhematWeight");
      if (w > 5) return t("order.valDhematWeightMax");
    }
    if (svc.shopping) {
      if (!storeName.trim()) return t("order.valStore");
      if (!shoppingList.trim()) return t("order.valList");
      // Bayar barang di muka (ITEM 6, 11 Des 2026): T-Mart/T-Shop +
      // Saldo wajib isi perkiraan harga barang (min. Rp1.000) — ditahan
      // bersama ongkir. Tunai/QRIS tetap opsional (bayar tunai ke
      // driver), jadi tidak divalidasi di sini; server menegakkan
      // aturan Saldo sebagai jaring pengaman.
      if (goodsEstimate !== "" && (!Number.isFinite(Number(goodsEstimate)) || Number(goodsEstimate) < 0)) {
        return t("order.valGoodsRequired");
      }
      if (pay === "Saldo Bakulanku") {
        const g = goodsEstimate === "" ? null : Math.round(Number(goodsEstimate));
        if (g == null || !Number.isFinite(g)) return t("order.valGoodsRequired");
        if (g < 1000) return t("order.valGoodsMin").replace("{min}", "1.000");
      }
    }
    if (svcId === "tfood") {
      if (!foodMerchantId) return t("order.valFoodMerchant");
      if (!foodMerchant) return t("order.foodMerchantClosedSelected");
      if (foodCartItems.length === 0) return t("order.valFoodItems");
      if (foodCartItems.some((it) => it.qty > 99)) return t("order.foodQtyMax");
      // Order terjadwal dinilai pada jam terjadwalnya, bukan
      // sekarang (inspeksi #26), dari jam_operasional yang
      // dikirim API publik. Tanpa jam_operasional (warung lama
      // tanpa jadwal) statusEfektif mengikuti saklar buka —
      // batas data API, server tetap memutuskan final.
      if (when === "scheduled" && schedDt && !statusEfektif(foodMerchant, schedDt).buka) {
        return t("order.valFoodClosedAtSchedule");
      }
    }
    if (when === "scheduled" && !step3Ready) return t("order.valSchedule");
    if (who === "other" && !step2Ready) return t("order.valGuest");
    return null;
  }

  // ---- Sheet voucher (langkah 4) ----
  // Buka sheet + cek kelayakan voucher ke server untuk layanan &
  // jarak saat ini. Gagal/503 (mis. migrasi 016 belum jalan) ->
  // sheet tetap tampil memakai pencocokan layanan di klien saja;
  // server memutuskan final saat order dibuat.
  // Kunci konteks cek voucher: hasil cek hanya berlaku untuk
  // layanan + jarak + total yang sama persis.
  const promoCheckKey = `${svcId}|${km == null ? "-" : km}|${total == null ? "-" : total}`;
  async function openPromoSheet() {
    setPromoSheetOpen(true);
    // Hasil cek lama dibersihkan SEBELUM cek baru berjalan
    // (inspeksi #25): sheet tidak menampilkan kelayakan/total
    // dari konteks sebelumnya selama menunggu.
    const seq = ++promoCheckSeqRef.current;
    setPromoCheck(null);
    if (!routeOk) {
      setPromoChecking(false);
      return;
    }
    setPromoChecking(true);
    const key = promoCheckKey;
    const res = await apiFetch("/promos/validate", {
      method: "POST",
      body: { service_key: svcId, distance_km: Math.round(km * 10) / 10 },
    }).catch(() => null);
    if (promoCheckSeqRef.current !== seq) return;
    setPromoChecking(false);
    if (res && res.ok) {
      setPromoCheck({ key, data: res.data });
    } else {
      setPromoCheck({ key, error: (res && res.error) || "unavailable", code: res?.data?.code || null });
    }
  }
  // Daftar voucher untuk sheet: gabungkan pencocokan layanan klien
  // + hasil cek server (bila ada). eligible=false -> seksi "Gak
  // tersedia sekarang" beserta alasannya (termasuk minimal order:
  // voucher dengan tarif di bawah minimal masuk seksi ini).
  const promoCheckCurrent = promoCheck && promoCheck.key === promoCheckKey ? promoCheck : null;
  const promoSheetItems = PROMOS.map((p) => {
    const serverEntry = promoCheckCurrent?.data?.promos?.find((e) => e.promo_id === p.id) || null;
    const clientApplies = total != null && promoAppliesToService(p, svcId) && promoMeetsMinOrder(p, total);
    const serverDiscount = serverEntry && serverEntry.eligible
      ? serverEntry.discount_amount
      : null;
    const clientCalc = clientApplies ? calculateDiscount(p, total) : null;
    return {
      promo: p,
      eligible: serverEntry ? serverEntry.eligible : clientApplies,
      discount: serverDiscount ?? clientCalc?.discount ?? 0,
      totalAfter: serverEntry && serverEntry.eligible
        ? serverEntry.total_after_discount
        : clientCalc?.totalAfter ?? total,
      reason: serverEntry
        ? serverEntry.reason
        : voucherReason(p),
    };
  });
  const promoAvailable = promoSheetItems
    .filter((i) => i.eligible)
    .sort((a, b) => b.discount - a.discount);
  const promoUnavailable = promoSheetItems.filter((i) => !i.eligible);
  const promoCheckFailed = Boolean(promoCheckCurrent?.error);

  async function submitOrder() {
    // Kunci sinkron (Paket B #4): ketuk dua kali sebelum state
    // submitting sempat render tidak boleh mengirim dua POST.
    // Sesudah order tercipta (createdOrder) tombol tetap terkunci
    // walau dispatch gagal — tidak ada form pesan ulang.
    if (submitLockRef.current || createdOrder) return;
    const problem = validateStep4();
    if (problem) {
      setErr(problem);
      return;
    }
    submitLockRef.current = true;
    const finish = () => {
      submitLockRef.current = false;
      setSubmitting(false);
    };
    setErr("");
    setSubmitting(true);
    // T-Food: muat ulang warung/menu tepat sebelum submit
    // (inspeksi #26). Warung tutup/menu habis/harga berubah
    // sesudah muat sebelumnya menghentikan submit ini dengan
    // pesan jujur + keadaan segar tampil; pelanggan memeriksa
    // lalu menekan Pesan lagi. Gagal muat ulang juga berhenti —
    // tidak mengirim berdasarkan daftar basi.
    if (svcId === "tfood") {
      const fresh = await reloadFoodMerchants();
      if (!fresh.ok) {
        finish();
        setErr(t("order.foodReloadFailedSubmit"));
        return;
      }
      if (fresh.problem) {
        finish();
        setErr(fresh.problem);
        return;
      }
    }
    const isScheduled = when === "scheduled" && schedDt;
    const body = {
      service_type: svc.id,
      variant: svc.variant,
      pickup_address: pickupPlace.label || pickup,
      pickup_lat: pickupPlace.lat,
      pickup_lng: pickupPlace.lon,
      destination_address: destPlace.label || dest,
      destination_lat: destPlace.lat,
      destination_lng: destPlace.lon,
      // Pemberhentian (maks 5): alamat + koordinat tiap stop yang
      // sudah terpetakan; server menyimpan + driver melihatnya.
      stops: stops.filter((st) => st.place).map((st) => ({
        address: st.place.label || st.text,
        lat: st.place.lat,
        lng: st.place.lon,
      })),
      distance_km: Math.round(km * 10) / 10,
      duration_min: routeMinutes ?? null,
      payment_method: PAYMENT_VALUE[pay],
      guest_name: who === "other" ? guestName.trim() : null,
      guest_phone: who === "other" ? guestDigits : null,
      scheduled_at: isScheduled ? schedDt.toISOString() : null,
      package_weight_kg: svcId === "dhemat" ? Number(weightKg) : null,
      store_name: svc.shopping ? storeName.trim() : null,
      shopping_list: svc.shopping ? shoppingList.trim() : null,
      goods_estimate: svc.shopping && goodsEstimate !== "" ? Math.round(Number(goodsEstimate)) : null,
      // T-Food: merchant + item yang dipesan. Server memvalidasi ulang
      // ke DB (merchant aktif, menu aktif, harga cocok) dan menghitung
      // ulang total makanan — angka klien tidak pernah dipercaya.
      // (Butuh patch orders route — lihat laporan ITEM 3.)
      food_order: svcId === "tfood"
        ? {
            merchant_id: foodMerchantId,
            items: foodCartItems,
            note: foodNote.trim() ? foodNote.trim().slice(0, 200) : null,
            // Promo warung yang diterapkan otomatis + diskon yang
            // dilihat pelanggan (server memvalidasi ulang; berubah
            // -> 409 PROMO_UNAVAILABLE, order tidak dibuat).
            merchant_promo_id: foodPromoBest?.promo?.id || null,
            merchant_promo_discount: foodPromoBest ? foodPromoDiscount : null,
          }
        : null,
      // Voucher yang dipakai (null = tanpa voucher). Server menghitung
      // ulang potongan + menegakkan S&K; bila tidak layak, order
      // ditolak dan TIDAK dibuat (409/503 + pesan wajar).
      promo_id: promoAppliesNow ? promoId : null,
    };
    // Sidik jari niat (Paket B #4): rute/layanan/isi yang berarti.
    // distance_km/duration_min sengaja di luar — hitung ulang rute
    // yang bergetar sedikit bukan niat baru. Sidik jari sama ->
    // kunci sama -> server mengembalikan order yang sama (Saldo
    // tidak terpotong dua kali); berubah -> UUID baru.
    const fingerprint = JSON.stringify({
      ...body,
      distance_km: undefined,
      duration_min: undefined,
    });
    const intent = idempotencyKeyForIntent(idemRef.current, fingerprint, () =>
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
          }),
    );
    idemRef.current = intent;
    body.idempotency_key = intent.key;
    const res = await apiFetch("/orders", { method: "POST", body });
    if (!res.ok) {
      finish();
      if (res.status === 401) {
        // Sesi habis / belum masuk: isian tetap tersimpan di state,
        // pelanggan masuk dulu lalu menekan "Pesan sekarang" lagi.
        setNeedsLogin(true);
        setSessionKnown(false);
        setErr(t("order.sessionExpired"));
        return;
      }
      // Promo warung berubah sejak pratinjau: muat ulang daftar
      // warung/promo supaya badge + total yang terlihat segar,
      // keranjang tetap dipertahankan.
      if (
        res.data?.code === "PROMO_UNAVAILABLE"
        || res.data?.code === "MERCHANT_CLOSED"
        || res.data?.code === "MENU_UNAVAILABLE"
      ) {
        // Keadaan warung/menu berubah di server: muat ulang daftar
        // segar (rekonsiliasi memberi tahu yang tutup/habis).
        reloadFoodMerchants();
      }
      setErr(friendlyError(res, t));
      return;
    }
    const orderId = res.data?.order?.id;
    if (!orderId) {
      finish();
      setErr(t("order.orderFailed"));
      return;
    }
    // Order SUDAH tercipta di server (termasuk replay idempotency):
    // kunci form pesan ulang mulai titik ini (Paket B #4).
    setCreatedOrder({
      id: orderId,
      serviceLabel: `${svc.name} — ${svc.variant}`,
      total: res.data?.order?.total_fare ?? null,
      dispatchFailed: false,
    });
    if (isScheduled) {
      // Order TERJADWAL: dibuat berstatus SCHEDULED, JANGAN panggil
      // dispatch — driver baru dicari mendekati jadwalnya. Tampilkan
      // panel konfirmasi di tempat. Total memakai total_fare server
      // (sudah setelah diskon bila voucher dipakai).
      finish();
      setScheduledOrder({
        id: orderId,
        when: schedDt.toISOString(),
        serviceLabel: `${svc.name} — ${svc.variant}`,
        total: res.data?.order?.total_fare ?? (promoAppliesNow ? displayDiscountedTotal : displayTotal),
      });
      return;
    }
    // T-Food langsung (Batch C): JANGAN panggil dispatch — order
    // masuk tahap merchant dulu (PENDING), driver baru dicari setelah
    // warung READY (backend juga menggerbang dispatch). Langsung ke
    // Aktivitas seperti order biasa; tahap warung tampil di sana.
    if (svcId === "tfood") {
      finish();
      setSearchingOrder({ id: orderId, merchantStage: true, total: res.data?.order?.total_fare ?? null });
      return;
    }
    // Order biasa: cari driver, lalu arahkan ke layar tunggu SEARCHING.
    const disp = await apiFetch("/dispatch", { method: "POST", body: { order_id: orderId } });
    finish();
    if (!disp.ok) {
      // Dispatch gagal TAPI order sudah tercipta (Saldo sudah
      // terpotong bila bayar Saldo): tampilkan panel keadaan order
      // itu — BUKAN form pesan ulang (Paket B #4). Pelanggan bisa
      // mencoba dispatch lagi untuk order yang sama atau membuka
      // Aktivitas; order tidak pernah dibuat dua kali.
      setCreatedOrder((prev) =>
        prev && prev.id === orderId ? { ...prev, dispatchFailed: true } : prev,
      );
      setErr(`${friendlyError(disp, t)}${t("order.dispatchFailedSuffix")}`);
      return;
    }
    setSearchingOrder({ id: orderId, merchantStage: false, total: res.data?.order?.total_fare ?? null });
  }

  // Coba dispatch lagi untuk order yang SUDAH tercipta (panel
  // createdOrder) — tidak membuat order baru.
  async function retryDispatch() {
    if (!createdOrder?.id || retryingDispatch) return;
    setRetryingDispatch(true);
    const disp = await apiFetch("/dispatch", {
      method: "POST",
      body: { order_id: createdOrder.id },
    });
    setRetryingDispatch(false);
    if (!disp.ok) {
      setErr(`${friendlyError(disp, t)}${t("order.dispatchFailedSuffix")}`);
      return;
    }
    setSearchingOrder({ id: createdOrder.id, merchantStage: false, total: createdOrder.total ?? null });
  }

  // ---- Navigasi langkah ----
  // Tanpa indikator langkah (Uber tidak punya): maju lewat tombol
  // "Lanjut"/chip, mundur lewat tombol "Kembali" di tiap langkah.
  function goNext() {
    setErr("");
    const next = Math.min(4, step + 1);
    setStep(next);
  }
  function goBack() {
    setErr("");
    setStep((s) => Math.max(1, s - 1));
  }
  // Chip "Sekarang" (langkah 1/4) → halaman jadwal (langkah 3).
  // Dari langkah 1, "Lanjut"/"Kembali" di langkah 3 kembali ke langkah 1.
  function openSchedule(fromStep) {
    setErr("");
    setReturnStep(fromStep === 1 ? 1 : null);
    setStep(3);
  }
  function scheduleNext() {
    setErr("");
    if (returnStep != null) {
      const r = returnStep;
      setReturnStep(null);
      setStep(r);
      return;
    }
    goNext();
  }
  function scheduleBack() {
    setErr("");
    if (returnStep != null) {
      const r = returnStep;
      setReturnStep(null);
      setStep(r);
      return;
    }
    goBack();
  }
  function clearSchedule() {
    setWhen("now");
    setSchedDate("");
    setSchedTime("");
    setSchedMode("pickup");
    setDateOpen(false);
    setTimeOpen(false);
    setCalPicker(null);
    setErr("");
  }

  // Dialog penumpang: dibuka sebagai langkah 2, atau dari chip
  // "Untuk saya" di langkah 1/4 (overlay, tetap di langkah itu).
  const riderDialogOpen = step === 2 || riderOverlay;
  const riderMode = step === 2 ? "step" : "overlay";
  function closeRiderDialog() {
    if (riderMode === "step") {
      goBack();
    } else {
      setRiderOverlay(false);
    }
  }
  function riderDone() {
    if (riderMode === "step") {
      if (!step2Ready) {
        setErr(step2Hint || t("order.step2Incomplete"));
        return;
      }
      setErr("");
      setRiderOverlay(false);
      goNext();
      return;
    }
    setErr("");
    setRiderOverlay(false);
  }

  const whenChipLabel = when === "now"
    ? t("order.whenNow")
    : schedDt
      // Tanggal + jam JEMPUT sebenarnya (mode tiba lintas tengah
      // malam: jemput bisa di hari sebelum tanggal tiba).
      ? t("order.whenScheduledAt")
          .replace("{date}", schedDt.toLocaleDateString(locale, { day: "numeric", month: "short" }))
          .replace("{time}", `${String(schedDt.getHours()).padStart(2, "0")}:${String(schedDt.getMinutes()).padStart(2, "0")}`)
      : t("order.whenScheduled");
  const whoChipLabel = who === "me"
    ? t("order.whoMe")
    : guestName.trim()
      ? t("order.whoOther").replace("{name}", guestName.trim())
      : t("order.whoOtherFallback");
  const accountName = sessionUser?.name || sessionUser?.email || t("order.accountFallback");
  const selectedUnavailable = svc.comingSoon || (km != null && svc.maxDistanceKm != null && km > svc.maxDistanceKm);

  // Panel order sudah tercipta tapi dispatch gagal (Paket B #4):
  // menggantikan form — pelanggan melihat keadaan ordernya dan
  // jalan ke Aktivitas / coba cari driver lagi, bukan tombol Pesan
  // yang membuat order kedua.
  if (createdOrder?.dispatchFailed && !scheduledOrder) {
    return (
      <div className="order-nujek wz-sched-done">
        <div className="sheet order-sheet">
          <h2>{t("order.createdTitle")}</h2>
          <p className="sheet-sub">{t("order.createdDispatchFailed")}</p>
          <div className="qo-summary">
            <p><strong>{createdOrder.serviceLabel}</strong></p>
            <p>{t("order.sumPickup").replace("{value}", pickup)}</p>
            <p>{t("order.sumDest").replace("{value}", dest)}</p>
            {createdOrder.total != null && (
              <p>{t("order.sumTotal").replace("{value}", rupiah(createdOrder.total))}</p>
            )}
            <p>{t("order.createdSearching")}</p>
          </div>
          {err && <p className="qo-error" role="alert">{err}</p>}
          <button
            type="button"
            className="btn btn-order btn-block"
            onClick={retryDispatch}
            disabled={retryingDispatch}
          >
            {retryingDispatch ? t("order.submitting") : t("order.retryDispatch")}
          </button>
          <Link className="btn btn-ghost btn-block" href="/dashboard/aktivitas">{t("order.viewActivity")}</Link>
        </div>
      </div>
    );
  }

  // Panel konfirmasi order terjadwal (menggantikan form setelah sukses).
  if (scheduledOrder) {
    return (
      <div className="order-nujek wz-sched-done">
        <div className="sheet order-sheet">
          <h2>{t("order.scheduledTitle")}</h2>
          <p className="sheet-sub">{t("order.scheduledSub")}</p>
          <div className="qo-summary">
            <p><strong>{scheduledOrder.serviceLabel}</strong></p>
            <p>{t("order.sumPickupTime").replace("{value}", formatDateTime(scheduledOrder.when, lang))}</p>
            <p>{t("order.sumPickup").replace("{value}", pickup)}</p>
            <p>{t("order.sumDest").replace("{value}", dest)}</p>
            <p>{t("order.sumDistance").replace("{value}", routeKm != null ? `${kmText(routeKm)} km` : "-")}{routeMinutes ? ` · ±${routeMinutes} ${t("order.minutesUnit")}` : ""}</p>
            <p>{t("order.sumTotal").replace("{value}", rupiah(scheduledOrder.total))}</p>
            <p>{t("order.sumPay").replace("{value}", payLabel(pay))}</p>
            {who === "other" && <p>{t("order.sumPassenger").replace("{value}", `${guestName.trim()} (${guestPhone.trim()})`)}</p>}
          </div>
          <Link className="btn btn-order btn-block" href="/dashboard/aktivitas">{t("order.viewActivity")}</Link>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => {
              // Niat baru: kunci idempotency + kunci form direset.
              setScheduledOrder(null);
              setCreatedOrder(null);
              idemRef.current = null;
              setStep(1);
            }}
          >
            {t("order.newOrder")}
          </button>
        </div>
      </div>
    );
  }

  if (searchingOrder) {
    return (
      <SearchingDriverScreen
        orderId={searchingOrder.id}
        pickup={pickupPlace ? { label: pickupPlace.label || pickup, lat: pickupPlace.lat, lng: pickupPlace.lon } : null}
        destination={destPlace ? { label: destPlace.label || dest, lat: destPlace.lat, lng: destPlace.lon } : null}
        chipLabel={`${svc.name} \u00b7 ${svc.variant}`}
        vehicleKind={svcId === "tfood" ? "food" : svc.kind === "Delivery" || svc.kind === "Belanja" ? "package" : svcId === "hemat" || svcId === "xl" ? "car" : "motor"}
        paymentLabel={pay}
        total={searchingOrder.total ?? bookTotal}
        discount={promoDiscount}
        appFee={APP_FEE}
        merchantStage={searchingOrder.merchantStage}
        points={bookPoints}
        dark={dark}
        onAssigned={(o) => { window.location.href = `/dashboard/aktivitas?order=${encodeURIComponent(o.id)}`; }}
        onGoHome={() => { window.location.href = "/beranda"; }}
      />
    );
  }

  return (
    <div className={`order-nujek qo-uber${step === 4 ? " qo-uber--step4 wz-step4" : ""}`}>
      {/* Langkah 4 ("Choose a ride") full-screen ala Gojek: peta
          TomTom jadi background penuh (header + menu bawah
          disembunyikan AppShell di /pesan-cepat), kartu alamat
          jemput/tujuan di atas peta, tombol kembali chip bundar
          di kiri tengah peta, zoom +/− jadi satu pill di kanan
          tengah (diatur CSS), atribusi TomTom tetap terlihat.
          Hanya tombol "Gelap" (darkOnly, tanpa "Riwayat") di
          kanan atas peta, di bawah kartu alamat. */}
      {step === 4 && (
        <div className="qo-map">
          <OrderMapPanel
            pickupPlace={pickupPlace}
            destPlace={destPlace}
            route={routeGeometry}
            pickMode={null}
            onPickMode={() => {}}
            onPlacePicked={placePicked}
            onTextPicked={textPicked}
            routePill={null}
            darkOnly
            locate={locateProp}
            accuracyCircle={accuracyCircle}
            focusPoint={focusPoint}
            height={380}
            // Ruang lebih di atas (kartu alamat), bawah (sheet ringkas),
            // dan kanan (kontrol zoom) supaya rute + pin tidak
            // tersembunyi di balik panel.
            fitPadding={{ top: 170, bottom: 230, left: 60, right: 80 }}
          />
          {/* TIDAK ada lagi tombol kembali di peta: satu-satunya chip
              kembali kini menempel di sheet (qo-sheet-back) dan ikut
              naik-turun bersama sheet — seperti contoh Gojek
              (Andrea 11 Des 02:15 WIB: jangan 3 chip, cukup 1). */}
          {/* Kartu alamat lonjong kecil ala Gojek (Andrea 11 Des
              03:38 WIB): pill, bukan kotak; baris jemput (panah naik
              hijau), pemberhentian (angka oranye, maks 5), tujuan
              (titik oranye). Ketuk baris untuk ubah titik itu di
              langkah 1; tombol "+ Tambah" di kanan menambah stop. */}
          <div className="qo-addr-card" ref={addrCardRef}>
            <div className="qo-addr-rows">
              <button
                type="button"
                className="qo-addr-row"
                onClick={() => { setFocusTarget("pickup"); setStep(1); }}
              >
                <span className="qo-addr-icon qo-addr-icon--pickup wz-addr-dot" aria-hidden="true" />
                <span className="qo-addr-text">{pickup || t("order.mapPickerPickup")}</span>
              </button>
              {stops.map((st, i) => (
                <div className="qo-addr-stop" key={i}>
                  <button
                    type="button"
                    className="qo-addr-row"
                    onClick={() => { setFocusTarget(`stop:${i}`); setStep(1); }}
                    aria-label={t("order.stopLabel").replace("{n}", String(i + 1))}
                  >
                    <span className="qo-addr-icon qo-addr-icon--stop" aria-hidden="true">{i + 1}</span>
                    <span className="qo-addr-text">{st.place ? (st.place.short || st.text) : t("order.stopPlaceholder")}</span>
                  </button>
                  <button
                    type="button"
                    className="qo-addr-x"
                    onClick={() => removeStop(i)}
                    aria-label={t("order.removeStop").replace("{n}", String(i + 1))}
                  >
                    ✕
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="qo-addr-row"
                onClick={() => { setFocusTarget("dest"); setStep(1); }}
              >
                <span className="qo-addr-icon qo-addr-icon--dest wz-addr-pin" aria-hidden="true" />
                <span className="qo-addr-text">{dest || t("order.mapPickerDest")}</span>
              </button>
            </div>
            {stops.length < 5 && (
              <button type="button" className="qo-addr-add" onClick={addStop} aria-label={t("order.addStopFull")}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                {t("order.addStop")}
              </button>
            )}
          </div>
          {/* Keterangan akurasi GPS / pesan gagal akuratkan lokasi:
              pill kecil di bawah kartu alamat, kiri, tidak menutupi
              kolom tombol bulan + target di kanan. */}
          {renderLocateStatus("map")}
        </div>
      )}

      {/* ============ LANGKAH 1 — Rencanakan perjalanan ============ */}
      {/* Halaman putih polos TANPA peta dan TANPA indikator langkah
          (seperti "Plan your ride" Uber): tombol kembali, judul besar
          di tengah, dua kolom abu-abu (titik jemput, kotak tujuan),
          chip "Sekarang"/"Untuk saya". "Pilih dari peta" adalah baris
          di dalam daftar saran; "Pakai lokasi saya" tombol di bawah
          daftar saran (keduanya via footerRows AddressInput).
          Jarak yang tampil HANYA jarak TomTom yang sudah terhitung. */}
      {step === 1 && (
        <div className="qo-plan wz-plan">
          <div className="wz-plan-head">
            <Link className="qo-plan-back ui-round-btn" href="/beranda" aria-label={t("order.backHome")}>
              <ServiceIcon name="back" size={22} />
            </Link>
            <h2 className="qo-plan-title ui-screen-title">{t("order.planTitle")}</h2>
          </div>
          <div className="qo-plan-fields ui-route-card wz-route-card">
            <AddressInput variant="uber" label={t("order.pickupLabel")} icon="dot" inputRef={pickupInputRef} ariaLabel={t("order.pickupLabel")} value={pickup} onChange={(v) => { pickupTouchedRef.current = true; clearRoute(); setPickup(v); setPickupPlace(null); }} onSelect={(p) => placePicked("pickup", p)} placeholder={t("order.pickupLabel")}
              saved={savedPlaces} onSavedSelect={(p) => placePicked("pickup", { label: p.address, short: p.address, lat: p.lat, lon: p.lng })}
              footerRows={[
                { icon: "pin", label: t("order.pickFromMap"), onClick: () => setMapPicker("pickup") },
                { icon: "target", label: locating ? t("order.locating") : t("order.useMyLocation"), onClick: useMyLocation, disabled: locating, asButton: true },
              ]}
            />
            <span className="qo-plan-connector" aria-hidden="true" />
            <AddressInput variant="uber" label={t("order.destLabel")} icon="square" inputRef={destInputRef} ariaLabel={t("order.destLabel")} value={dest} onChange={(v) => { clearRoute(); setDest(v); setDestPlace(null); }} onSelect={(p) => placePicked("dest", p)} placeholder={t("order.destPlaceholder")}
              saved={savedPlaces} onSavedSelect={(p) => placePicked("dest", { label: p.address, short: p.address, lat: p.lat, lon: p.lng })}
              footerRows={[
                { icon: "pin", label: t("order.pickFromMap"), onClick: () => setMapPicker("dest") },
              ]}
            />
            {stops.map((st, i) => (
              <div className="qo-stop-field" key={i}>
                <AddressInput variant="uber" label={t("order.stopLabel").replace("{n}", String(i + 1))} icon="square"
                  inputRef={(el) => { stopInputRefs.current[i] = el; }}
                  ariaLabel={t("order.stopLabel").replace("{n}", String(i + 1))}
                  value={st.text}
                  onChange={(v) => { clearRoute(); setStops((prev) => prev.map((s2, j) => (j === i ? { text: v, place: null } : s2))); }}
                  onSelect={(pl) => placePicked(`stop:${i}`, pl)}
                  placeholder={t("order.stopPlaceholder")}
                  saved={savedPlaces} onSavedSelect={(pl) => placePicked(`stop:${i}`, { label: pl.address, short: pl.address, lat: pl.lat, lon: pl.lng })}
                  footerRows={[
                    { icon: "pin", label: t("order.pickFromMap"), onClick: () => setMapPicker(`stop:${i}`) },
                  ]}
                />
                <button
                  type="button"
                  className="qo-stop-x"
                  onClick={() => removeStop(i)}
                  aria-label={t("order.removeStop").replace("{n}", String(i + 1))}
                >
                  ✕
                </button>
              </div>
            ))}
            {stops.length < 5 && (
              <button type="button" className="ui-add-pill wz-add-stop" onClick={addStop} aria-label={t("order.addStopFull")}>
                <ServiceIcon name="plus" size={14} /> {t("order.addStop")}
              </button>
            )}
            {stops.length >= 5 && <p className="sheet-hint">{t("order.stopsMax")}</p>}
          </div>
          <WhenWhoChips
            whenLabel={whenChipLabel}
            whoLabel={whoChipLabel}
            onWhen={() => openSchedule(1)}
            onWho={() => setRiderOverlay(true)}
            t={t}
          />
          {renderLocateStatus("inline")}
          {routeStatus === "loading" && <p className="sheet-hint">{t("order.calcRoute")}</p>}
          {routeOk && <p className="sheet-hint">{t("order.routeOk").replace("{km}", kmText(routeKm)).replace("{minutes}", String(routeMinutes))}</p>}
          {routeStatus === "failed" && <p className="sheet-hint">{t("order.routeFailed")}</p>}
          {routeStatus === "idle" && <p className="sheet-hint">{t("order.routeIdle")}</p>}
          {step1Hint && <p className="qo-error" role="alert">{step1Hint}</p>}
          <button type="button" className="ui-cta wz-cta" onClick={goNext} disabled={!step1Ready}>
            <span className="ui-cta-main"><span className="ui-cta-label">{t("common.continue")}</span></span>
            <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
          </button>
        </div>
      )}

      {/* ============ LANGKAH 3 — Kapan dijemput (halaman penuh) ============ */}
      {/* Ala "When do you want to be picked up?" Uber: toggle
          tersegmentasi, kolom tanggal (kalender kartu mengambang) +
          jam (dropdown mengambang, format 24 jam), manfaat. */}
      {step === 3 && (
        <div className="qo-schedule wz-schedule">
          <button type="button" className="wz-back-pill qo-back-btn" onClick={scheduleBack}>
            <ServiceIcon name="back" size={18} /> {t("common.back")}
          </button>
          <h2 className="qo-sheet-title ui-screen-title">{t("order.scheduleTitle")}</h2>
          <RouteMini pickup={pickup} dest={dest} km={routeKm} minutes={routeMinutes} loading={routeStatus === "loading"} failed={routeStatus === "failed"} t={t} />
          <div className="qo-seg ui-seg wz-seg" role="group" aria-label={t("order.scheduleTitle")}>
            <button type="button" className={when === "now" ? "ui-seg-on" : ""} aria-pressed={when === "now"} onClick={() => { setWhen("now"); setDateOpen(false); setTimeOpen(false); setCalPicker(null); }}>
              {t("order.scheduleNow")}
            </button>
            <button type="button" className={when === "scheduled" ? "ui-seg-on" : ""} aria-pressed={when === "scheduled"} onClick={() => setWhen("scheduled")}>
              {t("order.scheduleLater")}
            </button>
          </div>
          {when === "scheduled" && (
            <>
              {routeOk && (
                <div className="qo-seg ui-seg wz-seg" role="group" aria-label={t("order.scheduleKind")}>
                  <button type="button" className={schedMode === "pickup" ? "ui-seg-on" : ""} aria-pressed={schedMode === "pickup"} onClick={() => setSchedMode("pickup")}>{t("order.pickupAt")}</button>
                  <button type="button" className={schedMode === "dropoff" ? "ui-seg-on" : ""} aria-pressed={schedMode === "dropoff"} onClick={() => setSchedMode("dropoff")}>{t("order.arriveAt")}</button>
                </div>
              )}
              <p className="qo-context">{schedMode === "dropoff" ? t("order.calloutTo").replace("{dest}", dest || t("order.mapPickerDest")) : t("order.calloutFrom").replace("{pickup}", pickup || t("order.mapPickerPickup"))}</p>
              {(dateOpen || timeOpen) && (
                <div
                  className="qo-popover-backdrop"
                  aria-hidden="true"
                  onClick={() => { setDateOpen(false); setTimeOpen(false); setCalPicker(null); }}
                />
              )}
              <div className="qo-dt-wrap">
                <button
                  type="button"
                  className={`qo-datetime-field${dateOpen ? " active" : ""}`}
                  onClick={() => { setWhen("scheduled"); setDateOpen((v) => !v); setTimeOpen(false); setCalPicker(null); }}
                  aria-expanded={dateOpen}
                >
                  <span className="qo-dt-icon ui-tile ui-tile--blue"><ServiceIcon name="calendar" size={20} /></span>
                  <span className="qo-dt-body"><span className="qo-dt-label">{t("order.dateField")}</span><span className="qo-dt-value">{dateLabel(schedDate)}</span></span>
                  <ServiceIcon name="chevron" size={20} />
                </button>
                {dateOpen && (
                  <div className="qo-calendar" role="group" aria-label={t("order.pickDate")}>
                    <div className="qo-cal-head">
                      <button
                        type="button"
                        aria-label={t("order.prevMonth")}
                        disabled={calMonth <= thisMonthStart}
                        onClick={() => { setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1)); setCalPicker(null); }}
                      >
                        <ServiceIcon name="back" size={18} />
                      </button>
                      <span className="qo-cal-title">
                        <button type="button" aria-label={t("order.pickMonth")} onClick={() => setCalPicker(calPicker === "month" ? null : "month")}>
                          {MONTHS[calMonth.getMonth()]}
                        </button>
                        <button type="button" aria-label={t("order.pickYear")} onClick={() => setCalPicker(calPicker === "year" ? null : "year")}>
                          {calMonth.getFullYear()}
                        </button>
                      </span>
                      <button
                        type="button"
                        aria-label={t("order.nextMonth")}
                        disabled={calMonth >= maxMonthStart}
                        onClick={() => { setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1)); setCalPicker(null); }}
                      >
                        <ServiceIcon name="chevron" size={18} />
                      </button>
                    </div>
                    {calPicker === "month" ? (
                      <div className="qo-cal-picker" role="group" aria-label={t("order.pickMonth")}>
                        {MONTHS.map((name, i) => {
                          const first = new Date(calMonth.getFullYear(), i, 1);
                          const disabled = first < thisMonthStart || first > maxMonthStart;
                          return (
                            <button
                              key={name}
                              type="button"
                              disabled={disabled}
                              className={i === calMonth.getMonth() ? "selected" : ""}
                              onClick={() => { setCalMonth(new Date(calMonth.getFullYear(), i, 1)); setCalPicker(null); }}
                            >
                              {MONTHS_SHORT[i]}
                            </button>
                          );
                        })}
                      </div>
                    ) : calPicker === "year" ? (
                      <div className="qo-cal-picker" role="group" aria-label={t("order.pickYear")}>
                        {Array.from(
                          { length: maxMonthStart.getFullYear() - thisMonthStart.getFullYear() + 1 },
                          (_, i) => thisMonthStart.getFullYear() + i
                        ).map((y) => (
                          <button
                            key={y}
                            type="button"
                            className={y === calMonth.getFullYear() ? "selected" : ""}
                            onClick={() => {
                              let m = calMonth.getMonth();
                              const first = new Date(y, m, 1);
                              if (first < thisMonthStart) m = thisMonthStart.getMonth();
                              if (first > maxMonthStart) m = maxMonthStart.getMonth();
                              setCalMonth(new Date(y, m, 1));
                              setCalPicker(null);
                            }}
                          >
                            {y}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <>
                        <div className="qo-cal-grid" aria-hidden="true">
                          {WEEKDAYS.map((d) => (<span key={d}>{d}</span>))}
                        </div>
                        <div className="qo-cal-grid">
                          {calCells().map((d, i) => {
                            if (!d) return <span key={`blank-${i}`} />;
                            const ds = toDateInput(d);
                            const disabled = ds < todayStr || ds > maxDateStr;
                            return (
                              <button
                                key={ds}
                                type="button"
                                disabled={disabled}
                                className={`${ds === todayStr ? "today" : ""}${ds === schedDate ? " selected" : ""}`}
                                onClick={() => {
                                  setSchedDate(ds);
                                  setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1));
                                  setDateOpen(false);
                                  setCalPicker(null);
                                }}
                              >
                                {d.getDate()}
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          className="qo-cal-now"
                          onClick={() => { setWhen("now"); setSchedDate(""); setSchedTime(""); setDateOpen(false); setCalPicker(null); }}
                        >
                          {t("order.scheduleNow")}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="qo-dt-wrap">
                <button
                  type="button"
                  className={`qo-datetime-field${timeOpen ? " active" : ""}`}
                  onClick={() => { setWhen("scheduled"); setTimeOpen((v) => !v); setDateOpen(false); setCalPicker(null); }}
                  aria-expanded={timeOpen}
                >
                  <span className="qo-dt-icon ui-tile ui-tile--sky"><ServiceIcon name="clock" size={20} /></span>
                  <span className="qo-dt-body"><span className="qo-dt-label">{t("order.timeField")}</span><span className="qo-dt-value">{when === "now" ? t("order.whenNow") : (schedTime || t("order.pickTime"))}</span></span>
                  <ServiceIcon name="chevron" size={20} />
                </button>
                {timeOpen && (
                  <div className="qo-time-list" role="group" aria-label={t("order.pickTime")}>
                    <button
                      type="button"
                      aria-pressed={when === "now"}
                      onClick={() => { setWhen("now"); setTimeOpen(false); }}
                    >
                      {t("order.whenNow")}
                    </button>
                    {timeSlots().map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={when === "scheduled" && schedTime === t}
                        onClick={() => {
                          setWhen("scheduled");
                          if (!schedDate) setSchedDate(todayStr);
                          setSchedTime(t);
                          setTimeOpen(false);
                        }}
                      >
                        {t}
                      </button>
                    ))}
                    {timeSlots().length === 0 && (
                      <p className="sheet-hint">{t("order.noTimeToday")}</p>
                    )}
                  </div>
                )}
              </div>
              <p className="sheet-hint">{t("order.scheduleNote")}</p>
              {schedMode === "dropoff" && schedDt && schedArrivalDt && (
                <p className="sheet-hint" role="status">
                  {t("order.schedPickupAt")
                    .replace("{date}", schedDt.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" }))
                    .replace("{time}", `${String(schedDt.getHours()).padStart(2, "0")}:${String(schedDt.getMinutes()).padStart(2, "0")}`)}
                </p>
              )}
            </>
          )}
          {when === "now" && (
            <p className="sheet-hint">{t("order.nowNote")}</p>
          )}
          <div className="qo-benefits wz-benefits">
            <div className="qo-benefit">
              <ServiceIcon name="calendar" size={22} />
              <div><strong>{t("order.benefit1Title")}</strong><p>{t("order.benefit1Body")}</p></div>
            </div>
            <div className="qo-benefit">
              <ServiceIcon name="user" size={22} />
              <div><strong>{t("order.benefit2Title")}</strong><p>{t("order.benefit2Body")}</p></div>
            </div>
            <div className="qo-benefit">
              <ServiceIcon name="clock" size={22} />
              <div><strong>{t("order.benefit3Title")}</strong><p>{t("order.benefit3Body")}</p></div>
            </div>
            <Link href="/tanya-jawab">{t("order.seeTerms")}</Link>
          </div>
          {step3Hint && <p className="qo-error" role="alert">{step3Hint}</p>}
          <button type="button" className="ui-cta wz-cta" onClick={scheduleNext} disabled={!step3Ready}>
            <span className="ui-cta-main"><span className="ui-cta-label">{t("common.continue")}</span></span>
            <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
          </button>
          <button type="button" className="wz-btn-secondary" onClick={clearSchedule}>{t("order.clear")}</button>
        </div>
      )}

      {/* ============ LANGKAH 4 — Pilih layanan ============ */}
      {/* Sheet bisa digeser dari gagangnya (Andrea 11 Des 03:10 WIB):
          ringkas = gagang + kartu layanan (tetap terlihat saat
          digeser ke bawah, tidak hilang); ke atas = keterangan
          lengkap (filter kategori, cara bayar, voucher). Total +
          tombol Pesan selalu di footer permanen paling bawah.
          Ketuk gagang juga mengganti mode. */}
      {step === 4 && (
        <>
        <div ref={sheetRef} className={`sheet qo-sheet qo-sheet--float${sheetExpanded ? " qo-sheet--expanded" : " qo-sheet--collapsed"}`}>
          {/* SATU-SATUNYA tombol kembali (Andrea 11 Des 02:15 WIB):
              chip bundar menempel di sudut kiri atas sheet, ikut
              naik-turun bersama sheet seperti contoh Gojek. Tidak
              ada lagi chip kembali di peta maupun di baris nav. */}
          <button type="button" className="qo-back-chip qo-sheet-back" onClick={goBack} disabled={submitting} aria-label={t("common.back")}>
            <ServiceIcon name="back" size={22} />
          </button>
          {/* Ringkasan (gagang + petunjuk geser + kartu layanan)
              selalu dirender di atas isi lengkap: saat ringkas,
              sheet bergeser ke bawah sehingga hanya bagian ini yang
              terlihat di atas peta; saat terbuka penuh, isi lengkap
              (filter, cara bayar, voucher) ikut terlihat. Daftar
              layanan dibatasi tingginya saat ringkas (CSS) supaya
              sheet tidak menutupi peta bila layanannya banyak. */}
          <div ref={sheetPeekRef}>
          <button
            type="button"
            className="qo-sheet-drag"
            aria-expanded={sheetExpanded}
            aria-label={sheetExpanded ? t("order.sheetCollapseLabel") : t("order.sheetExpandLabel")}
            onPointerDown={sheetHandlePointerDown}
            onPointerMove={sheetHandlePointerMove}
            onPointerUp={sheetHandlePointerUp}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); sheetSnap(!sheetExpandedRef.current); } }}
          >
            <span className="qo-sheet-handle" aria-hidden="true" />
            <span className="qo-sheet-drag-label">{sheetExpanded ? t("order.sheetCollapseHint") : t("order.sheetExpandHint")}</span>
          </button>
          {routeStatus === "loading" && (
            <p className="sheet-hint" role="status">{t("order.loadingFareNote")}</p>
          )}
          {routeStatus === "failed" && (
            <p className="sheet-hint" role="alert">{t("order.routeFailed")}</p>
          )}
          {routeStatus === "idle" && (
            <p className="sheet-hint">{t("order.routeIdle")}</p>
          )}
          {/* Kartu layanan SELALU tampil — tidak menunggu rute selesai
              (dulu: macet di skeleton "Memuat pilihan layanan…" karena
              status rute tidak pernah selesai; lihat perbaikan bug di
              efek rute). Harga kartu & tombol pesan dihitung dari jarak
              yang sama, jadi keduanya selalu konsisten. Selama rute
              titik saat ini belum berhasil, kartu tidak menampilkan
              tarif apa pun (bukan tarif jarak contoh) dan tombol
              Pesan terkunci (inspeksi #8). */}
          <div className="qo-rides" role="group" aria-label={t("order.chooseService")}>
            {visibleServices.map((s) => {
              const cardQuote = quoteKm == null ? null : fareQuotes.get(quoteKey(s.id, quoteKm));
              const fare = cardQuote?.available ? cardQuote.total : null;
              const overLimit = km != null && s.maxDistanceKm != null && km > s.maxDistanceKm;
              const unavailable = Boolean(s.comingSoon || overLimit);
              // Voucher terpilih yang berlaku untuk layanan kartu ini
              // DAN memenuhi minimal order pada tarif kartu ini:
              // harga asli DICORET + harga setelah diskon di sampingnya.
              // Tarif kartu di bawah minimal -> harga normal, tanpa coret.
              const cardPromo = appliedPromo && fare != null
                && promoAppliesToService(appliedPromo, s.id)
                && promoMeetsMinOrder(appliedPromo, fare)
                ? calculateDiscount(appliedPromo, fare)
                : null;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`qo-ride${s.comingSoon ? " svc-coming-soon" : ""}`}
                  aria-pressed={s.id === svcId}
                  aria-disabled={s.comingSoon || undefined}
                  disabled={unavailable}
                  onClick={() => setSvcId(s.id)}
                  // Terpilih monokrom: latar chip abu + border ink
                  // (override .rb-customer di ui-wizard.css).
                >
                  <PastelServiceIcon name={SERVICE_ICON[s.id]} tone={SERVICE_TONE[s.id] || "gray"} size={28} />
                  <span className="qo-ride-body">
                    <span className="qo-ride-name">
                      {s.name}
                      <span className="qo-ride-cap"><ServiceIcon name="user" size={14} /> {t(`order.capacity.${s.id}`)}</span>
                    </span>
                    {/* Pendukung dari data nyata saja: varian, kapasitas,
                        durasi rute TomTom bila terhitung — bukan menit
                        jemput karangan. Delivery Hemat tanpa menit rute
                        (sampai hari yang sama 6–8 jam). */}
                    <span className="qo-ride-sub">
                      {s.comingSoon ? t("order.soonFare") : overLimit ? t("order.overLimit").replace("{max}", String(s.maxDistanceKm)) : `${t(`home.variant.${s.id}`)}${routeMinutes && s.id !== "dhemat" ? ` · ${t("order.tripMinutes").replace("{minutes}", String(routeMinutes))}${arriveClock ? ` · ${lang === "en" ? "arrive" : "sampai"} ${arriveClock}` : ""}` : ""}`}
                    </span>
                  </span>
                  <span className="qo-ride-price">
                    {s.comingSoon ? (
                      <small>{t("order.farePending")}</small>
                    ) : fare == null ? (
                      <small>{routeStatus === "failed" ? t("order.fareRouteFailed") : km != null && fareQuoteError ? t("order.fareQuoteFailed") : km != null ? t("order.fareQuoteLoading") : t("order.fareRouteLoading")}</small>
                    ) : cardPromo && cardPromo.discount > 0 ? (
                      <>
                        <s className="pv-strike">{rupiah(fare + APP_FEE)}</s> {rupiah(cardPromo.totalAfter + APP_FEE)}
                      </>
                    ) : (
                      rupiah(fare + APP_FEE)
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          </div>
            <div ref={sheetFullRef} className="qo-sheet-full">

          {/* Filter kategori: hanya bila semua layanan tampil
              (tanpa initialService) dan showOrderOptions aktif.
              Tidak ada lagi pilihan jarak perkiraan manual —
              jarak hanya dari rute titik saat ini (inspeksi #8). */}
          {!groupIds && showOrderOptions && (
            <div className="field wz-cat-field">
              <span className="field-label wz-cat-label" id="qo-cat-label">{t("order.categoryLabel")}</span>
              <div className="pill-tabs wz-cat-tabs" role="group" aria-labelledby="qo-cat-label">
                {CATEGORIES.map((c) => (
                  <button type="button" key={c.id} className={`pill-tab ui-chip${category === c.id ? " ui-chip--on" : ""}`} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{catLabel(c)}</button>
                ))}
              </div>
            </div>
          )}
          {svcId === "dhemat" && (
            <>
              <p className="sheet-hint">{t("order.dhematHint")}</p>
              <div className="field"><label htmlFor="qo-weight">{t("order.weightLabel")}</label><input id="qo-weight" type="number" min="0.1" max="5" step="0.1" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder={t("order.weightPlaceholder")} inputMode="decimal" /></div>
            </>
          )}
          {svc.shopping && (
            <>
              <div className="field"><label htmlFor="qo-store">{t("order.storeLabel")}</label><input id="qo-store" value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder={svcId === "tmart" ? t("order.storePlaceholderMart") : t("order.storePlaceholderShop")} /></div>
              <div className="field"><label htmlFor="qo-list">{t("order.listLabel")}</label><textarea id="qo-list" rows={3} value={shoppingList} onChange={(e) => setShoppingList(e.target.value)} placeholder={t("order.listPlaceholder")} /></div>
              <div className="field"><label htmlFor="qo-goods">{pay === "Saldo Bakulanku" ? t("order.goodsLabelSaldo") : t("order.goodsLabel")}</label><input id="qo-goods" type="number" min={pay === "Saldo Bakulanku" ? "1000" : "0"} value={goodsEstimate} onChange={(e) => setGoodsEstimate(e.target.value)} placeholder={t("order.goodsPlaceholder")} inputMode="numeric" /><small className="wz-field-note">{pay === "Saldo Bakulanku" ? t("order.goodsNoteSaldo") : t("order.goodsNote")}</small>
              {goodsExtra > 0 && bookTotal != null && (
                <small className="wz-field-note wz-goods-breakdown" role="status">
                  {t("order.goodsBreakdown")
                    .replace("{fare}", rupiah(bookTotal - goodsExtra))
                    .replace("{goods}", rupiah(goodsExtra))
                    .replace("{total}", rupiah(bookTotal))}
                </small>
              )}
              </div>
            </>
          )}
          {svcId === "tfood" && (
            <>
              <div className="field">
                <label htmlFor="qo-food-merchant">{t("order.foodMerchantLabel")}</label>
                {foodMerchants === null ? (
                  <p className="sheet-hint" role="status">{t("order.foodLoading")}</p>
                ) : foodMerchants.length === 0 ? (
                  <>
                    <p className="sheet-hint" role={foodLoadFailed ? "alert" : undefined}>{foodLoadFailed ? t("order.foodLoadFailed") : t("order.foodNoMerchant")}</p>
                    <button type="button" className="wz-food-retry" disabled={foodLoading} onClick={() => reloadFoodMerchants()}>
                      {foodLoading ? t("order.foodLoading") : t("order.foodRetry")}
                    </button>
                  </>
                ) : (
                  <select id="qo-food-merchant" value={foodMerchantId} onChange={(e) => { setFoodMerchantId(e.target.value); foodMerchantIdRef.current = e.target.value; setFoodCart({}); foodCartRef.current = {}; setFoodReviewsOpen(false); setFoodReviews(null); setFoodFreshNote(""); if (e.target.value) reloadFoodMerchants(); }}>
                    <option value="">{t("order.foodMerchantPlaceholder")}</option>
                    {foodMerchants.map((m) => {
                      const bestPercent = Array.isArray(m.promos) && m.promos.length > 0
                        ? Math.max(...m.promos.map((pr) => Number(pr.persen_diskon) || 0))
                        : 0;
                      // Bintang hanya dari ulasan asli (rating_count
                      // > 0); tanpa ulasan tidak ada bintang karangan.
                      const hasRating = Number(m.rating_count) > 0 && m.rating_avg != null;
                      const base = hasRating
                        ? t("order.foodMerchantRatingOption")
                            .replace("{name}", m.nama)
                            .replace("{avg}", Number(m.rating_avg).toFixed(1))
                            .replace("{count}", String(m.rating_count))
                        : m.nama;
                      return (
                        <option key={m.id} value={m.id}>
                          {bestPercent > 0
                            ? `${base} · ${t("order.foodPromoBadge").replace("{percent}", String(bestPercent))}`
                            : base}
                        </option>
                      );
                    })}
                  </select>
                )}
                {foodLoading && foodMerchants !== null && foodMerchants.length > 0 && (
                  <p className="sheet-hint" role="status">{t("order.foodRefreshing")}</p>
                )}
                {foodLoadFailed && foodMerchants !== null && foodMerchants.length > 0 && (
                  <>
                    <p className="sheet-hint" role="alert">{t("order.foodLoadFailed")}</p>
                    <button type="button" className="wz-food-retry" disabled={foodLoading} onClick={() => reloadFoodMerchants()}>
                      {foodLoading ? t("order.foodLoading") : t("order.foodRetry")}
                    </button>
                  </>
                )}
                {foodFreshNote && <p className="qo-error" role="alert">{foodFreshNote}</p>}
                {foodMerchant && when === "scheduled" && schedDt && (
                  <p className="sheet-hint" role="status">
                    {statusEfektif(foodMerchant, schedDt).buka
                      ? t("order.foodOpenAtSchedule")
                      : t("order.valFoodClosedAtSchedule")}
                  </p>
                )}
                {foodMerchant && (foodMerchant.foto_url || foodMerchant.alamat || foodMerchant.jam_buka) && (
                  <div className="wz-merchant-row">
                    {foodMerchant.foto_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={foodMerchant.foto_url} alt={foodMerchant.nama} loading="lazy" className="wz-merchant-img" />
                    )}
                    <small className="wz-merchant-meta">
                      {(foodMerchant.buka === true || foodMerchant.is_open === true) && (
                        <span className="wz-merchant-open">{t("order.foodOpenNow")}</span>
                      )}
                      {foodMerchant.alamat}
                      {foodMerchant.alamat && foodMerchant.jam_buka ? " · " : ""}
                      {foodMerchant.jam_buka
                        ? t("order.foodHours").replace("{open}", foodMerchant.jam_buka).replace("{close}", foodMerchant.jam_tutup || "")
                        : ""}
                    </small>
                  </div>
                )}
              </div>
              {foodMerchant && Number(foodMerchant.rating_count) > 0 && foodMerchant.rating_avg != null && (
                <>
                  <div className="mrc-wizard-rating">
                    <span>
                      {t("order.foodReviewAverage")
                        .replace("{avg}", Number(foodMerchant.rating_avg).toFixed(1))
                        .replace("{count}", String(foodMerchant.rating_count))}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ padding: "0.3rem 0.8rem" }}
                      aria-expanded={foodReviewsOpen}
                      onClick={async () => {
                        const next = !foodReviewsOpen;
                        setFoodReviewsOpen(next);
                        if (next && foodReviews === null) {
                          const r = await apiFetch(
                            `/food/reviews?merchant_id=${encodeURIComponent(foodMerchant.id)}&limit=20`,
                          );
                          setFoodReviews(
                            r.ok && Array.isArray(r.data?.reviews) ? r.data.reviews : [],
                          );
                        }
                      }}
                    >
                      {t(foodReviewsOpen ? "order.foodReviewHide" : "order.foodReviewShow")}
                    </button>
                  </div>
                  {foodReviewsOpen && (
                    <div className="mrc-wizard-reviews">
                      {foodReviews === null ? (
                        <p className="sheet-hint">{t("order.foodLoading")}</p>
                      ) : foodReviews.length === 0 ? (
                        <p className="sheet-hint">{t("order.foodReviewEmpty")}</p>
                      ) : (
                        foodReviews.map((review) => (
                          <div key={review.id} className="mrc-wizard-review">
                            <p style={{ margin: 0, fontWeight: 800 }}>
                              {review.customer_name || t("order.foodReviewCustomer")}{" "}
                              <span className="mrc-star-on" aria-hidden="true">★</span>{" "}
                              {Number(review.stars).toFixed(1)}
                            </p>
                            {review.comment && (
                              <p style={{ margin: "0.25rem 0 0" }}>{review.comment}</p>
                            )}
                            {review.reply && (
                              <div className="mrc-review-reply">
                                <p style={{ margin: 0, fontWeight: 800, color: "var(--ink)" }}>
                                  {t("order.foodReviewReply")}
                                </p>
                                <p style={{ margin: "0.25rem 0 0" }}>{review.reply}</p>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
              {foodMerchant && foodPromos.length > 0 && (
                <div className="mrc-promo-badges" aria-label={t("order.foodPromoDiscountRow")}>
                  {foodPromos.map((pr) => (
                    <span key={pr.id} className="mrc-promo-badge">
                      {t("order.foodPromoBadge").replace("{percent}", String(pr.persen_diskon))}
                      {" · "}{pr.nama}
                      <small>
                        {Number(pr.min_belanja) > 0
                          ? ` · ${t("order.foodPromoTermsMin").replace("{amount}", rupiah(pr.min_belanja))}`
                          : ""}
                        {pr.maks_diskon != null
                          ? ` · ${t("order.foodPromoTermsMax").replace("{amount}", rupiah(pr.maks_diskon))}`
                          : ""}
                      </small>
                    </span>
                  ))}
                </div>
              )}
              {foodMerchant && (
                foodMenus.length === 0 ? (
                  <p className="sheet-hint">{t("order.foodMenuEmpty")}</p>
                ) : (
                  <div>
                    {foodMenus.map((m, i) => {
                      const qty = foodCart[m.id] || 0;
                      const habis = foodMenuHabis(m);
                      // Kepala kategori saat kategori berganti mengikuti
                      // urutan server (kategori lalu urutan) — tanpa
                      // mengurutkan ulang di klien.
                      const showCat = m.kategori && m.kategori !== foodMenus[i - 1]?.kategori;
                      return (
                        <div key={m.id} className="wz-food-item">
                          {showCat && (
                            <p className="wz-food-cat">{m.kategori}</p>
                          )}
                          <div className={`wz-food-row${habis ? " wz-food-row--off" : ""}`}>
                            {m.foto_url && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={m.foto_url} alt={m.nama} loading="lazy" className="wz-food-img" />
                            )}
                            <span className="wz-food-main">
                              <span className="wz-food-name">
                                {m.nama}
                                {habis && <span className="wz-food-soldout">{t("order.foodSoldOut")}</span>}
                              </span>
                              {m.deskripsi && (
                                <span className="wz-food-desc">{m.deskripsi}</span>
                              )}
                              <span className="wz-food-price">{rupiah(m.harga)}</span>
                            </span>
                            <span className="wz-food-qty">
                              <button type="button" aria-label={t("order.foodQtyLess").replace("{name}", m.nama)} disabled={qty === 0 || habis} onClick={() => setFoodCart((c) => { const n = { ...c }; if ((n[m.id] || 0) <= 1) delete n[m.id]; else n[m.id] -= 1; return n; })} className="wz-food-qty-btn">−</button>
                              <span aria-live="polite" className="wz-food-qty-num">{habis ? 0 : qty}</span>
                              <button type="button" aria-label={t("order.foodQtyMore").replace("{name}", m.nama)} disabled={habis || qty >= 99} onClick={() => setFoodCart((c) => ({ ...c, [m.id]: Math.min(99, (c[m.id] || 0) + 1) }))} className="wz-food-qty-btn">+</button>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
              {foodCartItems.length > 0 && (
                <>
                  <p className="wz-food-subtotal">{t("order.foodSubtotal")}: {rupiah(foodSubtotal)}</p>
                  {foodPromoBest && (
                    <>
                      <p className="wz-food-subtotal">
                        {t("order.foodPromoDiscountRow")}: −{rupiah(foodPromoDiscount)}
                        {" · "}{rupiah(foodSubtotal - foodPromoDiscount)}
                      </p>
                      <p className="sheet-hint">
                        {t("order.foodPromoApplied").replace("{name}", foodPromoBest.promo.nama)}
                      </p>
                    </>
                  )}
                  {foodPromoMinHint && (
                    <p className="sheet-hint">
                      {t("order.foodPromoMinHint")
                        .replace("{amount}", rupiah(Number(foodPromoMinHint.min_belanja) - foodSubtotal))
                        .replace("{name}", foodPromoMinHint.nama)}
                    </p>
                  )}
                </>
              )}
              <div className="field">
                <label htmlFor="qo-food-note">{t("dash.foodNote.label")}</label>
                <textarea
                  id="qo-food-note"
                  rows={2}
                  maxLength={200}
                  value={foodNote}
                  onChange={(e) => setFoodNote(e.target.value.slice(0, 200))}
                  placeholder={t("dash.foodNote.placeholder")}
                />
                <small className="wz-field-note">{t("dash.foodNote.hint")} {foodNote.length}/200</small>
              </div>
              <p className="sheet-hint">{t("order.foodDeliveryNote")}</p>
            </>
          )}
          {/* Baris bayar+voucher Figma: kiri metode terpilih, kanan
              Voucher; ketuk membuka pilihan yang sudah ada. */}
          <div className="qo-pay">
            <div className="wz-pay-grid">
              <button
                type="button"
                className="qo-pay-row"
                aria-expanded={payOpen}
                onClick={() => setPayOpen((v) => !v)}
              >
                <span className="qo-pay-icon ui-tile ui-tile--blue wz-pay-tile"><ServiceIcon name="wallet" size={20} /></span>
                <span className="qo-pay-body">
                  <span className="qo-pay-label">{t("order.payLabel")}</span>
                  <span className="qo-pay-value">{payShort(pay)}</span>
                </span>
                <span className="qo-pay-chev" aria-hidden="true"><ServiceIcon name="chevron" size={20} /></span>
              </button>
              <button
                type="button"
                className="qo-pay-row"
                aria-label={t("order.voucherTitle")}
                onClick={openPromoSheet}
              >
                <span className="qo-pay-icon ui-tile ui-tile--yellow wz-pay-tile"><ServiceIcon name="percent" size={20} /></span>
                <span className="qo-pay-body">
                  <span className="qo-pay-label">{t("order.voucherTitle")}</span>
                  <span className="qo-pay-value">
                    {promoAppliesNow
                      ? promoTitle(appliedPromo)
                      : applicablePromoCount > 0
                        ? t("order.voucherPill").replace("{count}", String(applicablePromoCount))
                        : t("order.voucherNoneShort")}
                  </span>
                </span>
                <span className="qo-pay-chev" aria-hidden="true"><ServiceIcon name="chevron" size={20} /></span>
              </button>
            </div>
            {payOpen && (
              <div className="qo-pay-options wz-pay-options" role="group" aria-label={t("order.payLabel")}>
                {PAYMENTS.map((p) => {
                  const unavailable = PAYMENTS_UNAVAILABLE.has(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      className={`qo-pay-option${unavailable ? " qo-pay-option--unavailable" : ""}`}
                      aria-pressed={pay === p && !unavailable}
                      aria-disabled={unavailable || undefined}
                      disabled={unavailable}
                      onClick={() => { if (!unavailable) { setPay(p); setPayOpen(false); } }}
                    >
                      {unavailable ? t("order.payQrisUnavailable") : payLabel(p)}
                    </button>
                  );
                })}
              </div>
            )}
            {/* Pengungkapan Saldo: saldo dipotong saat order dibuat,
                termasuk order terjadwal (dipotong sekarang, bukan
                saat berangkat — keputusan Andrea 11 Des 2026). */}
            {pay === "Saldo Bakulanku" && (
              <p className="sheet-hint" role="note">{t("order.payBalanceNote")}</p>
            )}
            {/* Banner voucher yang belum terpakai DIHAPUS (Andrea
                11 Des 18:49 WIB): keterangan voucher cukup satu,
                yaitu sel "Voucher" di atas yang membuka sheet
                pilihan. Baris ini hanya tampil bila voucher SUDAH
                terpakai, sebagai status + satu-satunya tombol
                melepas voucher. */}
            {promoAppliesNow && !selectedUnavailable && (
              <div className="pv-row">
                <div className="pv-applied wz-voucher-banner" role="status">
                  <span className="pv-applied-icon" aria-hidden="true">
                    <ServiceIcon name="percent" size={18} />
                  </span>
                  <span className="pv-applied-text">
                    {t("order.voucherApplied").replace("{title}", promoTitle(appliedPromo)).replace("{amount}", rupiah(promoDiscount))}
                  </span>
                  <button
                    type="button"
                    className="pv-remove"
                    aria-label={t("order.voucherRemove")}
                    onClick={() => { setPromoId(null); setPromoNote(""); }}
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
          </div>

          {(needsLogin || sessionKnown === false) && (
            <div className="qo-login" role="alert">
              <p><strong>{t("order.loginTitle")}</strong></p>
              <p>{t("order.loginBody")}</p>
              <div className="qo-nav">
                <Link className="btn" href="/masuk">{t("order.signIn")}</Link>
                <Link className="btn btn-ghost" href="/daftar">{t("order.signUp")}</Link>
              </div>
            </div>
          )}
          {promoNote && <p className="qo-error" role="alert">{promoNote}</p>}
          {err && <p className="qo-error" role="alert">{err}</p>}
            </div>
        </div>
        {/* Footer Pesan PERMANEN di paling bawah layar (Andrea 11 Des
            02:36 WIB): di luar sheet, menempel ke tepi bawah stage —
            tidak pernah ikut bergeser/digulir bersama sheet, baik
            saat ringkas maupun terbuka penuh. Satu-satunya tombol
            Pesan di langkah 4. */}
        <div ref={footerRef} className="qo-book-footer">
          {/* Ikon kalender footer -> bottom sheet pilih jadwal ala
              Gojek (Andrea 11 Des 03:18 WIB), bukan lagi halaman
              jadwal langkah 3. Halaman langkah 3 tetap ada lewat
              chip "Sekarang" di langkah 1. */}
          <button type="button" className={`qo-book-cal${when === "scheduled" && schedDt ? " on" : ""}`} onClick={() => setSchedSheetOpen(true)} aria-label={t("order.scheduleTitle")} disabled={submitting}>
            <ServiceIcon name="calendar" size={22} />
          </button>
          {/* "Untuk saya" pindah ke footer sebagai ikon saja (Andrea
              11 Des 02:47 WIB): sejajar chip kalender, tanpa teks;
              hitam/putih bila pesan untuk orang lain. */}
          <button type="button" className={`qo-book-cal qo-book-who${who !== "me" ? " on" : ""}`} onClick={() => setRiderOverlay(true)} aria-label={whoChipLabel} disabled={submitting}>
            <ServiceIcon name="user" size={22} />
          </button>
          {selectedUnavailable ? (
            <button type="button" className="btn qo-order-off qo-book-btn wz-book-btn" disabled>
              {t("order.orderBtnUnavailable").replace("{name}", svc.name)}
            </button>
          ) : (
            <button type="button" className={`btn btn-order qo-book-btn wz-book-btn${!routeOk || total == null ? " wz-book-btn--off" : ""}`} onClick={submitOrder} disabled={submitting || !!createdOrder || !routeOk || total == null} aria-disabled={!routeOk || total == null}>
              {/* Dua baris (Andrea 11 Des 18:54 WIB): baris utama
                  "Pesan <layanan> · Rp<total>", di bawahnya poin
                  dengan logo koin kecil. Poin 0 -> baris poin tidak
                  tampil, tanpa ruang kosong sisa. */}
              <span className="qo-book-label wz-book-label">
                <span className="wz-book-main">
                  {submitting
                    ? t("order.submitting")
                    : !routeOk
                      ? routeStatus === "failed"
                        ? t("order.bookRouteFailed")
                        : routeStatus === "idle"
                          ? t("order.bookRouteIdle")
                          : t("order.bookRouteLoading")
                      : total == null
                        ? fareQuoteError
                          ? t("order.fareQuoteFailed")
                          : t("order.fareQuoteLoading")
                        : t("order.orderBtn").replace("{name}", svc.name).replace("{total}", rupiah(bookTotal))}
                </span>
                {!submitting && routeOk && bookPoints > 0 && (
                  <span className="wz-book-points">
                    <img src="/tinulung-poin.png" alt="" width={16} height={16} aria-hidden="true" loading="lazy" decoding="async" />
                    {t("order.orderBtnPointsLine").replace("{points}", bookPoints.toLocaleString(locale))}
                  </span>
                )}
              </span>
              <span className="qo-book-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
            </button>
          )}
        </div>
        </>
      )}

      {/* ============ BOTTOM SHEET PILIH JADWAL (ikon kalender footer) ============ */}
      {schedSheetOpen && (
        <ScheduleSheet
          initialWhen={when}
          initialDate={schedDate}
          initialTime={schedTime}
          schedMode={schedMode}
          routeMinutes={routeMinutes}
          todayStr={todayStr}
          maxDateStr={maxDateStr}
          weekdays={WEEKDAYS}
          t={t}
          onConfirm={({ date, time }) => { setWhen("scheduled"); setSchedDate(date); setSchedTime(time); setSchedSheetOpen(false); }}
          onClear={() => { clearSchedule(); setSchedSheetOpen(false); }}
          onClose={() => setSchedSheetOpen(false)}
        />
      )}

      {/* ============ DIALOG PENUMPANG (langkah 2 / chip) ============ */}
      {riderDialogOpen && (
        <div className="qo-overlay" onClick={closeRiderDialog}>
          <div
            className="qo-dialog ui-sheet wz-rider-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={t("order.riderTitle")}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="qo-sheet-handle ui-handle" aria-hidden="true" />
            <button type="button" className="qo-dialog-x" onClick={closeRiderDialog} aria-label={t("common.close")}>✕</button>
            <h2 className="qo-sheet-title ui-screen-title">{t("order.riderTitle")}</h2>
            <div className="qo-rider-rows">
              <button type="button" className="qo-rider-row" aria-pressed={who === "me"} onClick={() => setWho("me")}>
                <span className="qo-avatar ui-tile ui-tile--blue"><ServiceIcon name="user" size={22} /></span>
                <span className="qo-rider-body">
                  <strong>{t("order.riderMe")}</strong>
                  <small>{accountName}</small>
                </span>
                <span className={`qo-radio${who === "me" ? " on" : ""}`} aria-hidden="true" />
              </button>
              <button type="button" className="qo-rider-row" aria-pressed={who === "other"} onClick={() => setWho("other")}>
                <span className="qo-avatar ui-tile ui-tile--blue"><ServiceIcon name="user" size={22} /></span>
                <span className="qo-rider-body">
                  <strong>{t("order.riderOther")}</strong>
                  <small>{t("order.riderOtherSub")}</small>
                </span>
                <span className={`qo-radio${who === "other" ? " on" : ""}`} aria-hidden="true" />
              </button>
            </div>
            {who === "other" && (
              <>
                <div className="field">
                  <label htmlFor="qo-guest-name">{t("order.guestNameLabel")}</label>
                  <input id="qo-guest-name" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder={t("order.guestNamePlaceholder")} autoComplete="name" />
                </div>
                <div className="field">
                  <label htmlFor="qo-guest-phone">{t("order.guestPhoneLabel")}</label>
                  <input id="qo-guest-phone" value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder={t("order.guestPhonePlaceholder")} inputMode="tel" autoComplete="tel" />
                  <small className="wz-muted">{t("order.guestPhoneNote")}</small>
                </div>
              </>
            )}
            {who === "me" && (
              <p className="qo-rider-note">{t("order.riderMeNote")}</p>
            )}
            {err && riderMode === "step" && <p className="qo-error" role="alert">{err}</p>}
            <button type="button" className="ui-cta wz-cta" onClick={riderDone}>
              <span className="ui-cta-main"><span className="ui-cta-label">{t("order.riderDone")}</span></span>
              <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
            </button>
          </div>
        </div>
      )}

      {/* ============ SHEET VOUCHER (langkah 4) ============ */}
      {/* Pola bottom sheet yang sama seperti dialog penumpang
          (.qo-overlay/.qo-dialog). Seksi "Tersedia buat [layanan]"
          berisi voucher yang berlaku untuk layanan terpilih (badge
          "Paling hemat" pada potongan terbesar); seksi "Gak tersedia
          sekarang" berisi voucher yang tidak berlaku, digrey-kan
          beserta alasannya. TIDAK ADA paket langganan, voucher bank
          mitra, atau Group Order — hanya 2 voucher Tinulung. */}
      {promoSheetOpen && (
        <div className="qo-overlay" onClick={() => setPromoSheetOpen(false)}>
          <div
            className="qo-dialog pv-sheet wz-voucher-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={t("order.voucherTitle")}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="qo-sheet-handle ui-handle" aria-hidden="true" />
            <button type="button" className="qo-dialog-x" onClick={() => setPromoSheetOpen(false)} aria-label={t("common.close")}>✕</button>
            <h2 className="qo-sheet-title ui-screen-title">{t("order.voucherTitle")}</h2>
            {/* ITEM 17 (11 Des 2026): pill "Punya kode promo?"
                disembunyikan — belum ada kode promo yang berlaku,
                voucher dipakai langsung dari daftar di bawah. */}
            {/* Selama cek baru berjalan HANYA status cek yang
                tampil — hasil cek lama tidak ditampilkan
                (inspeksi #25). Rute belum berhasil: jujur, tanpa
                daftar voucher bertarif contoh. */}
            {promoChecking && <p className="sheet-hint" role="status">{t("order.voucherChecking")}</p>}
            {!promoChecking && !routeOk && (
              <p className="sheet-hint" role="alert">{routeStatus === "failed" ? t("order.valRouteFailed") : t("order.valRouteLoading")}</p>
            )}
            {!promoChecking && routeOk && promoCheckFailed && (
              <p className="sheet-hint">{t("order.voucherCheckFailed")}</p>
            )}
            {!promoChecking && routeOk && total != null && promoAvailable.length > 0 && (
              <>
                <h3 className="pv-section-title">{t("order.voucherAvailableFor").replace("{service}", svc.name).replace("{variant}", t(`home.variant.${svc.id}`))}</h3>
                {promoAvailable.map((item, idx) => (
                  <article key={item.promo.id} className="pv-card">
                    {idx === 0 && promoAvailable.length > 1 && (
                      <span className="pv-best">{t("order.voucherBest")}</span>
                    )}
                    <div className="pv-card-main">
                      <p className="pv-card-disc">{promoField(item.promo, "bannerTitle")}</p>
                      <p className="pv-card-sub">
                        {promoField(item.promo, "serviceLabel")} · {promoField(item.promo, "validity")}
                      </p>
                      <p className="pv-card-price">
                        {/* Total sheet = yang dibayar: ongkir +
                            biaya jasa + makanan T-Food/perkiraan
                            barang; diskon tetap hanya dari ongkir
                            (inspeksi #25). */}
                        {rupiah(total + APP_FEE + foodExtra + goodsExtra)} {t("order.voucherStruck")} <strong>{rupiah(item.totalAfter + APP_FEE + foodExtra + goodsExtra)}</strong>
                        {item.discount > 0 && ` · ${t("order.voucherSave")} ${rupiah(item.discount)}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn pv-use"
                      onClick={() => {
                        setPromoId(item.promo.id);
                        setPromoNote("");
                        setPromoSheetOpen(false);
                      }}
                    >
                      {promoId === item.promo.id ? t("order.voucherUsed") : t("order.voucherUse")}
                    </button>
                  </article>
                ))}
              </>
            )}
            {!promoChecking && routeOk && promoUnavailable.length > 0 && (
              <>
                <h3 className="pv-section-title">{t("order.voucherUnavailableTitle")}</h3>
                <p className="pv-section-sub">{t("order.voucherUnavailableSub")}</p>
                {promoUnavailable.map((item) => (
                  <article key={item.promo.id} className="pv-card pv-card--off">
                    <div className="pv-card-main">
                      <p className="pv-card-disc">{promoField(item.promo, "bannerTitle")}</p>
                      <p className="pv-card-sub">
                        {promoField(item.promo, "serviceLabel")} · {promoField(item.promo, "validity")}
                      </p>
                      {item.reason && <p className="pv-card-reason">{item.reason}</p>}
                    </div>
                  </article>
                ))}
              </>
            )}
            {promoAvailable.length === 0 && promoUnavailable.length === 0 && !promoChecking && routeOk && (
              <p className="sheet-hint">{t("order.voucherNone")}</p>
            )}
          </div>
        </div>
      )}

      {/* ============ PEMILIH TITIK DI PETA (dari baris "Pilih dari peta") ============ */}
      {/* Langkah 1 tidak punya peta inline — ketuk peta di overlay ini
          untuk memilih titik jemput/tujuan (geocoding balik TomTom).
          Menutup sendiri begitu titik dipilih atau dibatalkan. */}
      {mapPicker && (
        <div className="qo-map-picker wz-map-picker" role="dialog" aria-modal="true" aria-label={t("order.pickFromMap")}>
          <div className="qo-map-picker-bar">
            <button type="button" className="btn btn-ghost" onClick={() => setMapPicker(null)}>{t("common.cancel")}</button>
            <strong>{t("order.mapPickerTitle").replace("{which}", mapPicker === "pickup" ? t("order.mapPickerPickup") : typeof mapPicker === "string" && mapPicker.startsWith("stop:") ? t("order.stopLabel").replace("{n}", String(Number(mapPicker.slice(5)) + 1)) : t("order.mapPickerDest"))}</strong>
            <span className="qo-map-picker-spacer" aria-hidden="true" />
          </div>
          <OrderMapPanel
            pickupPlace={pickupPlace}
            destPlace={destPlace}
            route={routeGeometry}
            pickMode={mapPicker}
            onPickMode={(m) => { if (m === null) setMapPicker(null); }}
            onPlacePicked={(which, place) => { placePicked(which, place); setMapPicker(null); }}
            onTextPicked={(which, text) => { textPicked(which, text); setMapPicker(null); }}
            routePill={null}
            darkOnly
            locate={mapPicker === "pickup"
              ? { ...locateProp, onClick: async () => { if (await preciseLocate()) setMapPicker(null); } }
              : null}
            accuracyCircle={accuracyCircle}
            height="100%"
          />
          {renderLocateStatus("picker")}
          <p className="qo-map-picker-hint">{t("order.mapPickerHint").replace("{which}", mapPicker === "pickup" ? t("order.mapPickerPickup") : typeof mapPicker === "string" && mapPicker.startsWith("stop:") ? t("order.stopLabel").replace("{n}", String(Number(mapPicker.slice(5)) + 1)) : t("order.mapPickerDest"))}</p>
        </div>
      )}
    </div>
  );
}
