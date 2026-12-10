"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah } from "../lib/fares";
import { PROMOS, findPromo, promoAppliesToService, promoMeetsMinOrder, promoUnavailableReason, calculateDiscount } from "../lib/promos";
import { routeBetween, locateMe } from "../lib/osm";
import { apiFetch, fetchMySession, formatDateTime } from "../lib/tinulung-api";
import { getSession } from "../lib/dashboard";
import { fetchSavedPlaces } from "./savedPlaces";
import OrderMapPanel from "./OrderMapPanel";
import AddressInput from "./AddressInput";
import ServiceIcon from "./ServiceIcon";

// Ikon SVG per layanan (bukan emoji): motor, mobil, paket, makanan,
// rumah (belanja harian), label (personal shopper).
const SERVICE_ICON = {
  motor: "motor",
  bike_comfort: "motor",
  hemat: "car",
  xl: "car",
  dmotor: "box",
  dmobil: "box",
  dhemat: "box",
  tmart: "home",
  tshop: "tag",
  tfood: "food",
};

// Kapasitas yang tampil di kartu layanan langkah 4 (sesuai daftar yang
// sudah ada, bukan karangan): nama + ikon orang + kapasitas di sampingnya.
const CAPACITY = {
  motor: "1 penumpang",
  bike_comfort: "1 penumpang",
  hemat: "Maks. 4 penumpang",
  xl: "Maks. 6 penumpang",
  dmotor: "Maks. 5 kg",
  dmobil: "Paket besar",
  dhemat: "Maks. 5 kg",
  tmart: "Belanja",
  tshop: "Belanja",
  tfood: "Pesan makanan",
};

const DISTANCES = [2, 5, 10, 20];
const CATEGORIES = [
  { id: "all", label: "Semua layanan", kinds: null },
  { id: "penumpang", label: "Penumpang", kinds: ["Penumpang"] },
  { id: "delivery", label: "Antar paket", kinds: ["Delivery"] },
  { id: "belanja", label: "Belanja", kinds: ["Belanja"] },
  { id: "makanan", label: "Makanan", kinds: ["Makanan"] },
];
const PAYMENTS = ["Tunai", "QRIS", "Saldo Bakulanku"];
// Cara bayar yang tampil ke pelanggan -> nilai yang diterima server
// (POST /api/tinulung/orders hanya menerima "Tunai" | "QRIS" | "Saldo").
const PAYMENT_VALUE = { Tunai: "Tunai", QRIS: "QRIS", "Saldo Bakulanku": "Saldo" };

// Kelompok layanan per ubin Beranda: ubin yang diklik pelanggan
// menentukan layanan awal + kelompok yang tampil di langkah 4.
// Tanpa initialService, semua layanan tampil seperti sebelumnya.
const TILE_GROUPS = {
  motor: ["motor", "bike_comfort"],
  hemat: ["hemat", "xl"],
  dmotor: ["dmotor", "dmobil", "dhemat"],
  tmart: ["tmart"],
  tshop: ["tshop"],
};


const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
// Kalender ala Uber: minggu diawali Minggu.
const WEEKDAYS_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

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
// diterjemahkan ke kalimat yang bisa dibaca pelanggan — jangan pernah
// tampilkan kode mentah seperti DISTANCE_LIMIT / WEIGHT_LIMIT.
const FRIENDLY_ERRORS = {
  DISTANCE_LIMIT: "Delivery Hemat (Same Day) hanya untuk jarak maks. 15 km. Untuk jarak lebih jauh, pilih Delivery Motor.",
  WEIGHT_LIMIT: "Delivery Hemat (Same Day) hanya untuk paket maks. 5 kg. Untuk paket lebih berat, pilih Delivery Motor.",
  INVALID_BODY: "Ada isian yang belum lengkap atau tidak valid. Periksa lagi isian di langkah ini.",
  INVALID_SERVICE: "Layanan ini belum bisa dipesan (T-Food masih Segera).",
  NO_TARIFF: "Layanan ini belum punya tarif, belum bisa dipesan.",
  INVALID_PAYMENT: "Cara bayar tidak dikenal. Pilih Tunai, QRIS, atau Saldo Bakulanku.",
  INVALID_LOCATION: "Titik jemput atau tujuan belum terpetakan. Pilih alamat dari saran atau dari peta.",
  INVALID_ADDRESS: "Alamat jemput dan tujuan wajib diisi.",
  INVALID_DISTANCE: "Jarak perjalanan belum terhitung. Isi jemput dan tujuan dulu.",
  INVALID_STATUS: "Order ini sudah tidak bisa dicarikan driver lagi.",
  FORBIDDEN: "Order ini bukan milik akun yang sedang masuk.",
  NOT_FOUND: "Order tidak ditemukan.",
  PROMO_NOT_ELIGIBLE: "Voucher itu tidak bisa dipakai untuk pesanan ini.",
  PROMO_NOT_AVAILABLE: "Voucher belum tersedia. Coba lagi nanti.",
  INVALID_PROMO: "Voucher tidak dikenal.",
};
function friendlyError(result) {
  const code = result?.data?.code || result?.data?.error || null;
  if (code && FRIENDLY_ERRORS[code]) return FRIENDLY_ERRORS[code];
  const raw = result?.error;
  if (raw === "unavailable") return "Tidak bisa terhubung ke server Tinulung. Periksa koneksi, lalu coba lagi.";
  if (raw === "not-configured") return "Layanan pemesanan belum siap. Coba lagi sebentar lagi.";
  if (typeof raw === "string" && raw && !/^HTTP \d+$/.test(raw)) return raw;
  return "Pesanan belum bisa dibuat. Coba lagi sebentar lagi.";
}

// Chip jadwal + penumpang (dipakai ulang SAMA PERSIS di langkah 1 dan
// langkah 4, seperti Uber): "Sekarang" membuka halaman jadwal (langkah 3),
// "Untuk saya" membuka dialog penumpang (langkah 2).
function WhenWhoChips({ whenLabel, whoLabel, onWhen, onWho }) {
  return (
    <div className="qo-chips" role="group" aria-label="Jadwal dan penumpang">
      <button type="button" className="qo-chip" onClick={onWhen}>
        <ServiceIcon name="clock" size={16} />
        <span>{whenLabel}</span>
        <span className="qo-chip-chev" aria-hidden="true"><ServiceIcon name="chevron" size={14} /></span>
      </button>
      <button type="button" className="qo-chip" onClick={onWho}>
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
// kebenaran: hanya jarak OSRM yang sudah terhitung yang ditampilkan).
function RouteMini({ pickup, dest, km, minutes, loading }) {
  return (
    <div className="qo-route-mini">
      <p className="qo-route-mini-line">
        <span className="qo-route-mini-dot" aria-hidden="true" />
        <span className="qo-route-mini-text">{pickup} → {dest}</span>
      </p>
      <p className="qo-route-mini-meta">
        {km != null
          ? `${kmText(km)} km${minutes ? ` · ±${minutes} menit` : ""}`
          : loading
            ? "Menghitung jarak dari rute…"
            : "Jarak belum terhitung — isi jemput & tujuan dulu."}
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
//   - Langkah 4 "Pilih layanan" (layar "Choose a ride"): peta OSM
//     full-width di atas + bottom sheet — kartu layanan horizontal
//     (ikon, nama + kapasitas, harga) SELALU tampil (tidak menunggu
//     rute), chip jadwal/penumpang, baris cara bayar, tombol pesan.
//     Zoom jadi satu pill bertumpuk; callout "Dari/Ke" jadi kartu putih.
// Semua state hidup di komponen ini, jadi isian BERTAHAN saat pindah
// langkah maju/mundur. Tarif & rumus TIDAK berubah: total tampil saja
// (tanpa /km), dihitung totalFare yang sama. Order dibuat lewat
// POST /api/tinulung/orders; order biasa lalu dispatch + arah ke
// /dashboard/aktivitas, order terjadwal TIDAK dispatch dan menampilkan
// panel konfirmasi di tempat. Alamat tersimpan (GET /places) tampil
// di daftar saran langkah 1 bila pengguna masuk — lihat efek
// savedPlaces di bawah.
// Jarak: SATU sumber kebenaran — hanya jarak OSRM yang sudah terhitung
// (routeKm) yang tampil sebagai jarak perjalanan; sebelum terhitung,
// tampilkan status memuat, bukan angka contoh. Format jam 24 jam
// (konvensi Indonesia), bukan 12 jam seperti Uber.
// Props: showOrderOptions (filter kategori + jarak perkiraan, hanya bila
// tanpa initialService), initialService (id layanan dari ubin Beranda),
// initialSvc (id varian persis, mis. "bike_comfort" dari "Pesan lagi"),
// dan initialRoute (jemput + tujuan terisi otomatis dari "Pesan lagi",
// atau tujuan saja dari kolom pencarian Beranda — lihat
// pesan-cepat/page.jsx).
export default function QuickOrder({ showOrderOptions = true, initialService = null, initialSvc = null, initialRoute = null, initialPromo = null }) {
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
  const [route, setRoute] = useState(null);
  const [auto, setAuto] = useState({ status: "idle", km: null, minutes: null });
  const [km, setKm] = useState(5);
  const [svcId, setSvcId] = useState(initialSvcId);
  const [category, setCategory] = useState("all");
  const [pay, setPay] = useState("Tunai");
  const [payOpen, setPayOpen] = useState(false);
  // "Pilih dari peta" membuka pemilih titik di peta sebagai overlay
  // layar penuh (langkah 1 tidak lagi punya peta inline): "pickup" |
  // "dest" | null. Di dalam overlay, ketukan di peta memilih titik itu.
  const [mapPicker, setMapPicker] = useState(null);
  const [locating, setLocating] = useState(false);
  const pickupInputRef = useRef(null);
  const destInputRef = useRef(null);
  const [focusTarget, setFocusTarget] = useState(null);

  // Langkah 2 — untuk siapa (dialog penumpang).
  const [who, setWho] = useState("me");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  // Dialog penumpang dibuka dari chip (overlay) atau sebagai langkah 2.
  const [riderOverlay, setRiderOverlay] = useState(false);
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
  // Status pengiriman order.
  const [err, setErr] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [sessionKnown, setSessionKnown] = useState(null); // true/false/null(belum dicek)
  const [sessionUser, setSessionUser] = useState(null);
  const [scheduledOrder, setScheduledOrder] = useState(null);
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
      // Gagal/503/401: diam saja, saran Nominatim tetap jalan.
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
    if (!visibleServices.some((s) => s.id === svcId)) {
      setSvcId(visibleServices[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);
  const svc = SERVICES.find((s) => s.id === svcId) || SERVICES[1];
  const total = totalFare(svc, km);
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
  const [promoNote, setPromoNote] = useState("");
  const appliedPromo = promoId ? findPromo(promoId) : null;
  const promoAppliesNow = Boolean(
    appliedPromo
      && promoAppliesToService(appliedPromo, svcId)
      && promoMeetsMinOrder(appliedPromo, total),
  );
  const { discount: promoDiscount, totalAfter: discountedTotal } = promoAppliesNow
    ? calculateDiscount(appliedPromo, total)
    : { discount: 0, totalAfter: total };
  // Jumlah voucher yang berlaku untuk layanan terpilih DAN memenuhi
  // minimal order pada tarif saat ini (pill voucher).
  const applicablePromoCount = PROMOS.filter(
    (p) => promoAppliesToService(p, svcId) && promoMeetsMinOrder(p, total),
  ).length;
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
      setPromoNote(`Voucher ${p.title} tidak berlaku untuk layanan ini — voucher dilepas.`);
    } else if (!promoMeetsMinOrder(p, total)) {
      setPromoId(null);
      setPromoNote(`Total tarif di bawah Rp${(p.minOrder || 0).toLocaleString("id-ID")} — voucher ${p.title} dilepas.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svcId, promoId, total]);
  // Tarif baru pasti setelah rute jemput→tujuan terhitung; sebelumnya
  // yang tampil adalah tarif jarak contoh.
  const fareIsEstimate = auto.status !== "ok";
  // SATU sumber kebenaran jarak: hanya jarak OSRM yang sudah terhitung
  // (auto.status === "ok") yang boleh tampil sebagai jarak perjalanan.
  // Sebelum itu (idle/loading/failed) jaraknya null — komponen tampilan
  // WAJIB menampilkan status memuat/belum terhitung, bukan angka contoh
  // 5 km seolah-olah nyata (pernah tampil "5 km" di samping "~65 km").
  const routeKm = auto.status === "ok" ? auto.km : null;
  const routeMinutes = auto.status === "ok" ? auto.minutes : null;

  // Jemput diisi otomatis dari geolokasi perangkat bila diizinkan,
  // supaya jarak rute bisa dihitung tanpa menunggu ketikan manual.
  // Gagal/ditolak → diam saja, pengguna isi manual.
  useEffect(() => {
    let cancelled = false;
    setLocating(true);
    locateMe()
      .then((p) => {
        if (!cancelled && p) {
          setPickup(p.short);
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

  async function useMyLocation() {
    setLocating(true);
    const p = await locateMe();
    setLocating(false);
    if (p) {
      setPickup(p.short);
      setPickupPlace(p);
    }
  }

  // Jarak otomatis dari rute jalan (OSRM) begitu jemput & tujuan dipilih.
  // Bila salah satu titik belum terisi, rute dibersihkan dan tarif kembali
  // ke jarak contoh — jangan pakai jarak manual sebagai jarak sebenarnya.
  // PERBAIKAN BUG (10 Des 2026): penjaga pembatalan di bawah pernah
  // tertulis terbalik ("if (!cancelled) return") sehingga rute TIDAK
  // PERNAH selesai — status macet di "loading", kartu layanan langkah 4
  // macet di skeleton, dan km macet di jarak contoh. Sekarang benar:
  // abaikan hasil hanya bila efeknya sudah dibatalkan.
  useEffect(() => {
    if (!pickupPlace || !destPlace) {
      setRoute(null);
      setAuto({ status: "idle", km: null, minutes: null });
      return;
    }
    let cancelled = false;
    setAuto({ status: "loading", km: null, minutes: null });
    routeBetween(pickupPlace, destPlace)
      .then((r) => {
        if (cancelled) return;
        if (!r) {
          setAuto({ status: "failed", km: null, minutes: null });
          return;
        }
        setRoute(r.geometry);
        setKm(r.km);
        setAuto({ status: "ok", km: r.km, minutes: r.minutes });
      })
      .catch(() => {
        if (!cancelled) setAuto({ status: "failed", km: null, minutes: null });
      });
    return () => {
      cancelled = true;
    };
  }, [pickupPlace, destPlace]);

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
  // milik pengguna yang masuk, di atas saran Nominatim (via props
  // `saved` AddressInput) — ketuk mengisi kolom + koordinatnya.
  // HANYA dipanggil bila ada sesi lokal (getSession): tanpa sesi,
  // API tidak dipanggil sama sekali dan saran tersimpan tidak tampil.
  // Bila API gagal/503, daftar diam-diam kosong — saran Nominatim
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
      const el = focusTarget === "pickup" ? pickupInputRef.current : destInputRef.current;
      if (el) el.focus();
      setFocusTarget(null);
    }
  }, [step, focusTarget]);

  function placePicked(which, place) {
    if (which === "pickup") {
      setPickup(place.short);
      setPickupPlace(place);
      // Setelah jemput dipilih, fokus pindah ke kolom tujuan (Uber).
      destInputRef.current?.focus();
    } else {
      setDest(place.short);
      setDestPlace(place);
    }
  }
  function textPicked(which, text) {
    if (which === "pickup") {
      setPickup(text);
      setPickupPlace(null);
    } else {
      setDest(text);
      setDestPlace(null);
    }
  }

  // ---- Validasi per langkah ----
  // Langkah 1: "Lanjut" aktif hanya bila jemput & tujuan TERPETAKAN
  // (tempat terpilih dari saran/peta). Teks bebas tanpa koordinat tidak
  // cukup — jarak OSRM dan order butuh koordinat.
  const step1Ready = Boolean(pickupPlace && destPlace);
  const step1Hint = !pickupPlace || !destPlace
    ? "Pilih jemput dan tujuan dari saran alamat yang muncul, atau ketuk \"Pilih dari peta\" — alamat yang hanya diketik tanpa dipilih belum punya titik di peta."
    : null;

  const guestDigits = guestPhone.replace(/\D/g, "");
  const step2Ready = who === "me" || (guestName.trim().length > 0 && guestDigits.length >= 9);
  const step2Hint = who === "other" && !step2Ready
    ? "Isi nama penumpang dan nomor HP-nya (minimal 9 digit angka)."
    : null;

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
    if (schedMode === "dropoff" && auto.minutes) {
      return new Date(dt.getTime() - auto.minutes * 60000);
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
  const step3Ready = when === "now" || (
    schedDt && schedDt > new Date() && schedDate >= todayStr && schedDate <= maxDateStr &&
    (schedMode === "pickup" || auto.minutes)
  );
  const step3Hint = when === "scheduled" && !step3Ready
    ? (schedMode === "dropoff" && !auto.minutes
      ? "Jadwal tiba butuh jarak rute — isi jemput & tujuan dulu di langkah 1."
      : "Pilih tanggal (hari ini sampai 30 hari ke depan) dan jam yang masih di masa depan.")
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
      const buffer = schedMode === "dropoff" && auto.minutes ? auto.minutes + 20 : 40;
      const base = now.getTime() + buffer * 60000;
      const d = new Date(base);
      startMin = Math.ceil((d.getHours() * 60 + d.getMinutes()) / 10) * 10;
    }
    const slots = [];
    for (let m = startMin; m <= 23 * 60 + 50; m += 10) {
      slots.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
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
    if (!dateStr) return "Pilih tanggal";
    if (dateStr === todayStr) return "Hari ini";
    return new Date(`${dateStr}T00:00:00`).toLocaleDateString("id-ID", {
      weekday: "short", day: "numeric", month: "short", year: "numeric",
    });
  }

  // Validasi akhir di langkah 4 (sebelum POST order).
  function validateStep4() {
    if (svc.comingSoon) return "T-Food masih segera hadir — tarifnya menyusul, belum bisa dipesan dulu.";
    if (!step1Ready) return "Isi dulu titik jemput dan tujuan di langkah 1.";
    if (svcId === "dhemat") {
      if (km > 15) return "Delivery Hemat hanya untuk jarak maks. 15 km. Untuk jarak ini, pilih Delivery Motor.";
      const w = Number(weightKg);
      if (!weightKg || !Number.isFinite(w) || w <= 0) return "Isi berat paket (kg) untuk Delivery Hemat.";
      if (w > 5) return "Delivery Hemat hanya untuk paket maks. 5 kg. Untuk paket lebih berat, pilih Delivery Motor.";
    }
    if (svc.shopping) {
      if (!storeName.trim()) return "Isi nama toko tempat driver belanja.";
      if (!shoppingList.trim()) return "Isi daftar belanja.";
    }
    if (when === "scheduled" && !step3Ready) return "Jadwal penjemputan harus di masa depan (maks. 30 hari ke depan).";
    if (who === "other" && !step2Ready) return "Isi nama dan nomor HP penumpang dulu.";
    return null;
  }

  // ---- Sheet voucher (langkah 4) ----
  // Buka sheet + cek kelayakan voucher ke server untuk layanan &
  // jarak saat ini. Gagal/503 (mis. migrasi 016 belum jalan) ->
  // sheet tetap tampil memakai pencocokan layanan di klien saja;
  // server memutuskan final saat order dibuat.
  async function openPromoSheet() {
    setPromoSheetOpen(true);
    setPromoChecking(true);
    const res = await apiFetch("/promos/validate", {
      method: "POST",
      body: { service_key: svcId, distance_km: Math.round(km * 10) / 10 },
    });
    setPromoChecking(false);
    if (res.ok) {
      setPromoCheck(res.data);
    } else {
      setPromoCheck({ error: res.error || "unavailable", code: res.data?.code || null });
    }
  }
  // Daftar voucher untuk sheet: gabungkan pencocokan layanan klien
  // + hasil cek server (bila ada). eligible=false -> seksi "Gak
  // tersedia sekarang" beserta alasannya (termasuk minimal order:
  // voucher dengan tarif di bawah minimal masuk seksi ini).
  const promoSheetItems = PROMOS.map((p) => {
    const serverEntry = promoCheck?.promos?.find((e) => e.promo_id === p.id) || null;
    const clientApplies = promoAppliesToService(p, svcId) && promoMeetsMinOrder(p, total);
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
        : promoUnavailableReason(p, svcId, total),
    };
  });
  const promoAvailable = promoSheetItems
    .filter((i) => i.eligible)
    .sort((a, b) => b.discount - a.discount);
  const promoUnavailable = promoSheetItems.filter((i) => !i.eligible);
  const promoCheckFailed = Boolean(promoCheck?.error);

  async function submitOrder() {
    const problem = validateStep4();
    if (problem) {
      setErr(problem);
      return;
    }
    setErr("");
    setSubmitting(true);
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
      distance_km: Math.round(km * 10) / 10,
      duration_min: auto.minutes ?? null,
      payment_method: PAYMENT_VALUE[pay],
      guest_name: who === "other" ? guestName.trim() : null,
      guest_phone: who === "other" ? guestDigits : null,
      scheduled_at: isScheduled ? schedDt.toISOString() : null,
      package_weight_kg: svcId === "dhemat" ? Number(weightKg) : null,
      store_name: svc.shopping ? storeName.trim() : null,
      shopping_list: svc.shopping ? shoppingList.trim() : null,
      goods_estimate: svc.shopping && goodsEstimate !== "" ? Math.round(Number(goodsEstimate)) : null,
      // Voucher yang dipakai (null = tanpa voucher). Server menghitung
      // ulang potongan + menegakkan S&K; bila tidak layak, order
      // ditolak dan TIDAK dibuat (409/503 + pesan wajar).
      promo_id: promoAppliesNow ? promoId : null,
    };
    const res = await apiFetch("/orders", { method: "POST", body });
    if (!res.ok) {
      setSubmitting(false);
      if (res.status === 401) {
        // Sesi habis / belum masuk: isian tetap tersimpan di state,
        // pelanggan masuk dulu lalu menekan "Pesan sekarang" lagi.
        setNeedsLogin(true);
        setSessionKnown(false);
        setErr("Sesi kamu sudah habis atau belum masuk. Masuk dulu, lalu tekan \"Pesan\" lagi — isianmu tetap tersimpan.");
        return;
      }
      setErr(friendlyError(res));
      return;
    }
    const orderId = res.data?.order?.id;
    if (!orderId) {
      setSubmitting(false);
      setErr("Pesanan tidak bisa dibuat. Coba lagi sebentar lagi.");
      return;
    }
    if (isScheduled) {
      // Order TERJADWAL: dibuat berstatus SCHEDULED, JANGAN panggil
      // dispatch — driver baru dicari mendekati jadwalnya. Tampilkan
      // panel konfirmasi di tempat. Total memakai total_fare server
      // (sudah setelah diskon bila voucher dipakai).
      setSubmitting(false);
      setScheduledOrder({
        id: orderId,
        when: schedDt.toISOString(),
        serviceLabel: `${svc.name} — ${svc.variant}`,
        total: res.data?.order?.total_fare ?? (promoAppliesNow ? discountedTotal : total),
      });
      return;
    }
    // Order biasa: cari driver, lalu arahkan ke layar tunggu SEARCHING.
    const disp = await apiFetch("/dispatch", { method: "POST", body: { order_id: orderId } });
    setSubmitting(false);
    if (!disp.ok) {
      setErr(`${friendlyError(disp)} Pesananmu sudah dibuat — buka halaman Aktivitas untuk melihat statusnya.`);
      return;
    }
    window.location.href = "/dashboard/aktivitas";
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
        setErr(step2Hint || "Lengkapi dulu isian penumpang.");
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
    ? "Sekarang"
    : schedDt
      ? `Terjadwal · ${schedDt.toLocaleDateString("id-ID", { day: "numeric", month: "short" })} ${schedTime}`
      : "Terjadwal";
  const whoChipLabel = who === "me" ? "Untuk saya" : `Untuk ${guestName.trim() || "orang lain"}`;
  const accountName = sessionUser?.name || sessionUser?.email || "Akun Tinulung";
  const selectedUnavailable = svc.comingSoon || (svcId === "dhemat" && km > 15);

  // Panel konfirmasi order terjadwal (menggantikan form setelah sukses).
  if (scheduledOrder) {
    return (
      <div className="order-nujek">
        <div className="sheet order-sheet">
          <h2>Order terjadwal</h2>
          <p className="sheet-sub">Pesananmu sudah tersimpan. Driver akan dicari mendekati jadwal penjemputan.</p>
          <div className="qo-summary">
            <p><strong>{scheduledOrder.serviceLabel}</strong></p>
            <p>Jadwal jemput: {formatDateTime(scheduledOrder.when)}</p>
            <p>Jemput: {pickup}</p>
            <p>Tujuan: {dest}</p>
            <p>Jarak: {routeKm != null ? `${kmText(routeKm)} km` : `${kmText(km)} km (perkiraan)`}{routeMinutes ? ` · ±${routeMinutes} menit` : ""}</p>
            <p>Total ongkir: {rupiah(scheduledOrder.total)}</p>
            <p>Cara bayar: {pay}</p>
            {who === "other" && <p>Penumpang: {guestName.trim()} ({guestPhone.trim()})</p>}
          </div>
          <Link className="btn btn-order btn-block" href="/dashboard/aktivitas">Lihat Aktivitas</Link>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => {
              setScheduledOrder(null);
              setStep(1);
            }}
          >
            Buat pesanan baru
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="order-nujek qo-uber">
      {/* Peta OSM full-width (~55% layar) — HANYA di langkah 4
          ("Choose a ride"). Langkah 1 adalah halaman putih polos
          tanpa peta (seperti "Plan your ride" Uber); langkah 3 halaman
          penuh tanpa peta. Tombol kembali bundar di kiri atas peta,
          zoom +/− jadi satu pill di kanan tengah (diatur CSS),
          atribusi OSM tetap terlihat. Tanpa tombol "Riwayat"/"Gelap". */}
      {step === 4 && (
        <div className="qo-map">
          <OrderMapPanel
            pickupPlace={pickupPlace}
            destPlace={destPlace}
            route={route}
            pickMode={null}
            onPickMode={() => {}}
            onPlacePicked={placePicked}
            onTextPicked={textPicked}
            routePill={null}
            showTools={false}
            height={380}
          />
          <button type="button" className="qo-map-back" onClick={goBack} aria-label="Kembali ke langkah sebelumnya">
            <ServiceIcon name="back" size={22} />
          </button>
          <div className="qo-callouts">
            <button
              type="button"
              onClick={() => { setFocusTarget("dest"); setStep(1); }}
            >
              <span className="qo-callout-text">Ke {dest || "tujuan"}</span>
              <ServiceIcon name="chevron" size={16} />
            </button>
            <button
              type="button"
              onClick={() => { setFocusTarget("pickup"); setStep(1); }}
            >
              <span className="qo-callout-text">Dari {pickup || "titik jemput"}</span>
              <ServiceIcon name="chevron" size={16} />
            </button>
          </div>
        </div>
      )}

      {/* ============ LANGKAH 1 — Rencanakan perjalanan ============ */}
      {/* Halaman putih polos TANPA peta dan TANPA indikator langkah
          (seperti "Plan your ride" Uber): tombol kembali, judul besar
          di tengah, dua kolom abu-abu (titik jemput, kotak tujuan),
          chip "Sekarang"/"Untuk saya". "Pilih dari peta" adalah baris
          di dalam daftar saran; "Pakai lokasi saya" tombol di bawah
          daftar saran (keduanya via footerRows AddressInput).
          Jarak yang tampil HANYA jarak OSRM yang sudah terhitung. */}
      {step === 1 && (
        <div className="qo-plan">
          <Link className="qo-plan-back" href="/beranda" aria-label="Kembali ke Beranda">
            <ServiceIcon name="back" size={22} />
          </Link>
          <h2 className="qo-plan-title">Rencanakan perjalanan</h2>
          <div className="qo-plan-fields">
            <AddressInput variant="uber" label="Titik jemput" icon="dot" inputRef={pickupInputRef} ariaLabel="Titik jemput" value={pickup} onChange={(v) => { setPickup(v); setPickupPlace(null); }} onSelect={(p) => placePicked("pickup", p)} placeholder="Titik jemput"
              saved={savedPlaces} onSavedSelect={(p) => placePicked("pickup", { label: p.address, short: p.address, lat: p.lat, lon: p.lng })}
              footerRows={[
                { icon: "pin", label: "Pilih dari peta", onClick: () => setMapPicker("pickup") },
                { icon: "target", label: locating ? "Mendeteksi lokasi…" : "Pakai lokasi saya", onClick: useMyLocation, disabled: locating, asButton: true },
              ]}
            />
            <span className="qo-plan-connector" aria-hidden="true" />
            <AddressInput variant="uber" label="Tujuan" icon="square" inputRef={destInputRef} ariaLabel="Tujuan" value={dest} onChange={(v) => { setDest(v); setDestPlace(null); }} onSelect={(p) => placePicked("dest", p)} placeholder="Mau ke mana?"
              saved={savedPlaces} onSavedSelect={(p) => placePicked("dest", { label: p.address, short: p.address, lat: p.lat, lon: p.lng })}
              footerRows={[
                { icon: "pin", label: "Pilih dari peta", onClick: () => setMapPicker("dest") },
              ]}
            />
          </div>
          <WhenWhoChips
            whenLabel={whenChipLabel}
            whoLabel={whoChipLabel}
            onWhen={() => openSchedule(1)}
            onWho={() => setRiderOverlay(true)}
          />
          {auto.status === "loading" && <p className="sheet-hint">Menghitung jarak dari rute…</p>}
          {auto.status === "ok" && <p className="sheet-hint">Jarak rute: {kmText(auto.km)} km · ±{auto.minutes} menit. Tarif pasti dihitung dari jarak ini.</p>}
          {auto.status === "failed" && <p className="sheet-hint">Jarak otomatis belum tersedia — coba pilih titik lain dari saran atau peta.</p>}
          {auto.status === "idle" && <p className="sheet-hint">Isi jemput dan tujuan untuk jarak dan tarif pasti.</p>}
          {step1Hint && <p className="qo-error" role="alert">{step1Hint}</p>}
          <button type="button" className="btn btn-order btn-block" onClick={goNext} disabled={!step1Ready}>Lanjut</button>
        </div>
      )}

      {/* ============ LANGKAH 3 — Kapan dijemput (halaman penuh) ============ */}
      {/* Ala "When do you want to be picked up?" Uber: toggle
          tersegmentasi, kolom tanggal (kalender kartu mengambang) +
          jam (dropdown mengambang, format 24 jam), manfaat. */}
      {step === 3 && (
        <div className="qo-schedule">
          <button type="button" className="btn btn-ghost qo-back-btn" onClick={scheduleBack}>
            <ServiceIcon name="back" size={18} /> Kembali
          </button>
          <h2 className="qo-sheet-title">Kapan dijemput?</h2>
          <RouteMini pickup={pickup} dest={dest} km={routeKm} minutes={routeMinutes} loading={auto.status === "loading"} />
          <div className="qo-seg" role="group" aria-label="Kapan dijemput" style={{ marginTop: "1rem" }}>
            <button type="button" aria-pressed={when === "now"} onClick={() => { setWhen("now"); setDateOpen(false); setTimeOpen(false); setCalPicker(null); }}>
              Sekarang
            </button>
            <button type="button" aria-pressed={when === "scheduled"} onClick={() => setWhen("scheduled")}>
              Jadwalkan
            </button>
          </div>
          {when === "scheduled" && (
            <>
              {auto.status === "ok" && (
                <div className="qo-seg" role="group" aria-label="Jenis jadwal">
                  <button type="button" aria-pressed={schedMode === "pickup"} onClick={() => setSchedMode("pickup")}>Dijemput pukul</button>
                  <button type="button" aria-pressed={schedMode === "dropoff"} onClick={() => setSchedMode("dropoff")}>Tiba pukul</button>
                </div>
              )}
              <p className="qo-context">{schedMode === "dropoff" ? `Ke ${dest || "tujuan"}` : `Dari ${pickup || "titik jemput"}`}</p>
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
                  <span className="qo-dt-icon"><ServiceIcon name="calendar" size={20} /></span>
                  <span className="qo-dt-body"><span className="qo-dt-label">Tanggal</span><span className="qo-dt-value">{dateLabel(schedDate)}</span></span>
                  <ServiceIcon name="chevron" size={20} />
                </button>
                {dateOpen && (
                  <div className="qo-calendar" role="group" aria-label="Pilih tanggal">
                    <div className="qo-cal-head">
                      <button
                        type="button"
                        aria-label="Bulan sebelumnya"
                        disabled={calMonth <= thisMonthStart}
                        onClick={() => { setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1)); setCalPicker(null); }}
                      >
                        <ServiceIcon name="back" size={18} />
                      </button>
                      <span className="qo-cal-title">
                        <button type="button" aria-label="Pilih bulan" onClick={() => setCalPicker(calPicker === "month" ? null : "month")}>
                          {MONTHS_ID[calMonth.getMonth()]}
                        </button>
                        <button type="button" aria-label="Pilih tahun" onClick={() => setCalPicker(calPicker === "year" ? null : "year")}>
                          {calMonth.getFullYear()}
                        </button>
                      </span>
                      <button
                        type="button"
                        aria-label="Bulan berikutnya"
                        disabled={calMonth >= maxMonthStart}
                        onClick={() => { setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1)); setCalPicker(null); }}
                      >
                        <ServiceIcon name="chevron" size={18} />
                      </button>
                    </div>
                    {calPicker === "month" ? (
                      <div className="qo-cal-picker" role="group" aria-label="Pilih bulan">
                        {MONTHS_ID.map((name, i) => {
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
                              {name.slice(0, 3)}
                            </button>
                          );
                        })}
                      </div>
                    ) : calPicker === "year" ? (
                      <div className="qo-cal-picker" role="group" aria-label="Pilih tahun">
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
                          {WEEKDAYS_ID.map((d) => (<span key={d}>{d}</span>))}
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
                          Sekarang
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
                  <span className="qo-dt-icon"><ServiceIcon name="clock" size={20} /></span>
                  <span className="qo-dt-body"><span className="qo-dt-label">Jam</span><span className="qo-dt-value">{when === "now" ? "Sekarang" : (schedTime || "Pilih jam")}</span></span>
                  <ServiceIcon name="chevron" size={20} />
                </button>
                {timeOpen && (
                  <div className="qo-time-list" role="group" aria-label="Pilih jam">
                    <button
                      type="button"
                      aria-pressed={when === "now"}
                      onClick={() => { setWhen("now"); setTimeOpen(false); }}
                    >
                      Sekarang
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
                      <p className="sheet-hint">Tidak ada jam tersedia hari ini — pilih tanggal lain.</p>
                    )}
                  </div>
                )}
              </div>
              <p className="sheet-hint">Jadwal paling jauh 30 hari ke depan. Driver baru dicari mendekati jam penjemputan — order terjadwal tidak langsung dicarikan driver.</p>
            </>
          )}
          {when === "now" && (
            <p className="sheet-hint">Driver langsung dicari begitu kamu menekan &quot;Pesan&quot; di langkah terakhir.</p>
          )}
          <div className="qo-benefits">
            <div className="qo-benefit">
              <ServiceIcon name="calendar" size={22} />
              <div><strong>Jadwalkan sampai 30 hari ke depan</strong><p>Pilih tanggal hari ini sampai 30 hari ke depan; driver dicari mendekati jam penjemputan.</p></div>
            </div>
            <div className="qo-benefit">
              <ServiceIcon name="user" size={22} />
              <div><strong>Driver dicari untukmu</strong><p>Begitu jadwal hampir tiba, driver terdekat dicari dan detailnya muncul di halaman Aktivitas.</p></div>
            </div>
            <div className="qo-benefit">
              <ServiceIcon name="clock" size={22} />
              <div><strong>Fleksibel</strong><p>Order terjadwal bisa dibatalkan dari halaman Aktivitas sebelum driver dicari.</p></div>
            </div>
            <Link href="/tanya-jawab">Lihat syarat</Link>
          </div>
          {step3Hint && <p className="qo-error" role="alert">{step3Hint}</p>}
          <button type="button" className="btn btn-order btn-block" onClick={scheduleNext} disabled={!step3Ready}>Lanjut</button>
          <button type="button" className="btn btn-ghost btn-block" onClick={clearSchedule}>Hapus</button>
        </div>
      )}

      {/* ============ LANGKAH 4 — Pilih layanan ============ */}
      {step === 4 && (
        <div className="sheet qo-sheet">
          <span className="qo-sheet-handle" aria-hidden="true" />
          <h2 className="qo-sheet-title">Pilih layanan</h2>
          <WhenWhoChips
            whenLabel={whenChipLabel}
            whoLabel={whoChipLabel}
            onWhen={() => openSchedule(4)}
            onWho={() => setRiderOverlay(true)}
          />

          {/* Filter kategori + jarak perkiraan: hanya bila semua layanan
              tampil (tanpa initialService) dan showOrderOptions aktif.
              Jarak perkiraan manual hanya saat jarak rute belum terhitung
              (bila rute sudah ada, jarak memakai rute itu). */}
          {!groupIds && showOrderOptions && (
            <div className="field" style={{ marginTop: "0.75rem" }}>
              <span className="field-label" id="qo-cat-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>Kategori layanan</span>
              <div className="pill-tabs" role="group" aria-labelledby="qo-cat-label">
                {CATEGORIES.map((c) => (
                  <button type="button" key={c.id} className="pill-tab" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.label}</button>
                ))}
              </div>
            </div>
          )}
          {!groupIds && showOrderOptions && auto.status !== "ok" && (
            <div className="field"><label>Jarak perkiraan (km)</label>
              <div className="chips">{DISTANCES.map((d) => (<button type="button" key={d} className={`chip${km === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
              {auto.status === "failed" && <small style={{ color: "#5b6b8c" }}>Jarak otomatis belum tersedia, tarif memakai jarak contoh di atas.</small>}
            </div>
          )}
          {groupIds && auto.status === "failed" && (
            <p className="sheet-hint">Jarak otomatis belum tersedia — tarif memakai jarak contoh {kmText(km)} km.</p>
          )}

          {/* Kartu layanan SELALU tampil — tidak menunggu rute selesai
              (dulu: macet di skeleton "Memuat pilihan layanan…" karena
              status rute tidak pernah selesai; lihat perbaikan bug di
              efek rute). Harga kartu & tombol pesan dihitung dari jarak
              yang sama, jadi keduanya selalu konsisten. Saat rute masih
              dihitung, tarifnya memakai jarak contoh (diberi label). */}
          {auto.status === "loading" && (
            <p className="sheet-hint">Menghitung jarak dari rute… tarif di bawah masih memakai jarak contoh.</p>
          )}
          <div className="qo-rides" role="group" aria-label="Pilih layanan">
            {visibleServices.map((s) => {
              const fare = totalFare(s, km);
              const overLimit = s.id === "dhemat" && km > 15;
              const unavailable = Boolean(s.comingSoon || overLimit);
              // Voucher terpilih yang berlaku untuk layanan kartu ini
              // DAN memenuhi minimal order pada tarif kartu ini:
              // harga asli DICORET + harga setelah diskon di sampingnya.
              // Tarif kartu di bawah minimal -> harga normal, tanpa coret.
              const cardPromo = appliedPromo
                && promoAppliesToService(appliedPromo, s.id)
                && promoMeetsMinOrder(appliedPromo, fare)
                ? calculateDiscount(appliedPromo, fare)
                : null;
              return (
                <button
                  key={s.id}
                  type="button"
                  className="qo-ride"
                  aria-pressed={s.id === svcId}
                  disabled={unavailable}
                  onClick={() => setSvcId(s.id)}
                >
                  <span className="qo-ride-icon"><ServiceIcon name={SERVICE_ICON[s.id]} size={30} /></span>
                  <span className="qo-ride-body">
                    <span className="qo-ride-name">
                      {s.name}
                      <span className="qo-ride-cap"><ServiceIcon name="user" size={14} /> {CAPACITY[s.id] || s.meta}</span>
                    </span>
                    <span className="qo-ride-sub">
                      {s.comingSoon ? "Segera — tarif menyusul" : overLimit ? "Tidak tersedia · maks. 15 km" : s.variant}
                    </span>
                  </span>
                  <span className="qo-ride-price">
                    {s.comingSoon ? (
                      <small>Tarif menyusul</small>
                    ) : cardPromo && cardPromo.discount > 0 ? (
                      <>
                        <s className="pv-strike">{rupiah(fare)}</s> {rupiah(cardPromo.totalAfter)}
                      </>
                    ) : (
                      rupiah(fare)
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          {svcId === "dhemat" && (
            <>
              <p className="sheet-hint">Delivery Hemat: sampai di hari yang sama (6–8 jam), maks. berat paket 5 kg. Harga barang dibayar terpisah saat barang diterima.</p>
              <div className="field"><label htmlFor="qo-weight">Berat paket (kg) — maks. 5 kg</label><input id="qo-weight" type="number" min="0.1" max="5" step="0.1" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder="cth. 2" inputMode="decimal" /></div>
            </>
          )}
          {svc.shopping && (
            <>
              <div className="field"><label htmlFor="qo-store">Nama toko</label><input id="qo-store" value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder={svcId === "tmart" ? "cth. Alfamart Jl. Anggrek" : "cth. Toko Bangunan Jaya"} /></div>
              <div className="field"><label htmlFor="qo-list">Daftar belanja</label><textarea id="qo-list" rows={3} value={shoppingList} onChange={(e) => setShoppingList(e.target.value)} placeholder="cth. Beras 5 kg, minyak 2 liter, telur 1 kg" /></div>
              <div className="field"><label htmlFor="qo-goods">Perkiraan harga barang (Rp, opsional)</label><input id="qo-goods" type="number" min="0" value={goodsEstimate} onChange={(e) => setGoodsEstimate(e.target.value)} placeholder="cth. 150000" inputMode="numeric" /><small style={{ color: "#5b6b8c" }}>Harga barang dibayar terpisah ke driver saat barang diterima (tunai). Ongkir di atas belum termasuk harga barang.</small></div>
            </>
          )}
          <div className="qo-pay">
            <button
              type="button"
              className="qo-pay-row"
              aria-expanded={payOpen}
              onClick={() => setPayOpen((v) => !v)}
            >
              <span className="qo-pay-icon"><ServiceIcon name="wallet" size={20} /></span>
              <span className="qo-pay-body">
                <span className="qo-pay-label">Cara bayar</span>
                <span className="qo-pay-value">{pay}</span>
              </span>
              <span className="qo-pay-chev" aria-hidden="true"><ServiceIcon name="chevron" size={20} /></span>
            </button>
            {payOpen && (
              <div className="qo-pay-options" role="group" aria-label="Pilih cara bayar">
                {PAYMENTS.map((p) => (
                  <button key={p} type="button" className="qo-pay-option" aria-pressed={pay === p} onClick={() => { setPay(p); setPayOpen(false); }}>
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>

          {(needsLogin || sessionKnown === false) && (
            <div className="qo-login" role="alert">
              <p><strong>Masuk dulu untuk memesan</strong></p>
              <p>Pesanan butuh akun Tinulung. Isianmu tetap tersimpan — masuk dulu, lalu tekan &quot;Pesan&quot; lagi.</p>
              <div className="qo-nav">
                <Link className="btn" href="/masuk">Masuk</Link>
                <Link className="btn btn-ghost" href="/daftar">Daftar</Link>
              </div>
            </div>
          )}
          {/* Baris voucher (di atas tombol Pesan): pill "N voucher
              buatmu" membuka sheet voucher; bila voucher dipakai,
              tampil chip + tombol lepas. Tombol Pesan menampilkan
              total SETELAH diskon. */}
          {applicablePromoCount > 0 && !selectedUnavailable && (
            <div className="pv-row">
              {promoAppliesNow ? (
                <div className="pv-applied" role="status">
                  <span className="pv-applied-icon" aria-hidden="true">
                    <ServiceIcon name="percent" size={18} />
                  </span>
                  <span className="pv-applied-text">
                    Voucher dipakai: {appliedPromo.title} · hemat {rupiah(promoDiscount)}
                  </span>
                  <button
                    type="button"
                    className="pv-remove"
                    aria-label="Lepas voucher"
                    onClick={() => { setPromoId(null); setPromoNote(""); }}
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <button type="button" className="pv-pill" onClick={openPromoSheet}>
                  <span className="pv-pill-icon" aria-hidden="true">
                    <ServiceIcon name="percent" size={18} />
                  </span>
                  <span className="pv-pill-text">{applicablePromoCount} voucher buatmu</span>
                  <span className="pv-pill-chev" aria-hidden="true">
                    <ServiceIcon name="chevron" size={18} />
                  </span>
                </button>
              )}
            </div>
          )}
          {promoNote && <p className="qo-error" role="alert">{promoNote}</p>}
          {err && <p className="qo-error" role="alert">{err}</p>}
          <div className="qo-nav">
            <button type="button" className="btn btn-ghost" onClick={goBack} disabled={submitting}>Kembali</button>
            {selectedUnavailable ? (
              <button type="button" className="btn qo-order-off" style={{ flex: 1 }} disabled>
                {`${svc.name} tidak tersedia`}
              </button>
            ) : (
              <button type="button" className="btn btn-order" style={{ flex: 1 }} onClick={submitOrder} disabled={submitting}>
                {submitting ? "Membuat pesanan…" : `Pesan ${svc.name} · ${rupiah(promoAppliesNow ? discountedTotal : total)}`}
              </button>
            )}
          </div>
          <p className="qo-fare-note">Total sudah termasuk seluruh biaya perjalanan.{fareIsEstimate ? " Tarif memakai jarak contoh." : ""}</p>
        </div>
      )}

      {/* ============ DIALOG PENUMPANG (langkah 2 / chip) ============ */}
      {riderDialogOpen && (
        <div className="qo-overlay" onClick={closeRiderDialog}>
          <div
            className="qo-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih penumpang"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="qo-sheet-handle" aria-hidden="true" />
            <button type="button" className="qo-dialog-x" onClick={closeRiderDialog} aria-label="Tutup">✕</button>
            <h2 className="qo-sheet-title">Pilih penumpang</h2>
            <div className="qo-rider-rows">
              <button type="button" className="qo-rider-row" aria-pressed={who === "me"} onClick={() => setWho("me")}>
                <span className="qo-avatar"><ServiceIcon name="user" size={22} /></span>
                <span className="qo-rider-body">
                  <strong>Saya</strong>
                  <small>{accountName}</small>
                </span>
                <span className={`qo-radio${who === "me" ? " on" : ""}`} aria-hidden="true" />
              </button>
              <button type="button" className="qo-rider-row" aria-pressed={who === "other"} onClick={() => setWho("other")}>
                <span className="qo-avatar"><ServiceIcon name="user" size={22} /></span>
                <span className="qo-rider-body">
                  <strong>Pesan untuk orang lain</strong>
                  <small>Mereka akan menerima detail perjalanan</small>
                </span>
                <span className={`qo-radio${who === "other" ? " on" : ""}`} aria-hidden="true" />
              </button>
            </div>
            {who === "other" && (
              <>
                <div className="field">
                  <label htmlFor="qo-guest-name">Nama penumpang</label>
                  <input id="qo-guest-name" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="cth. Budi Santoso" autoComplete="name" />
                </div>
                <div className="field">
                  <label htmlFor="qo-guest-phone">Nomor HP penumpang</label>
                  <input id="qo-guest-phone" value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="cth. 081234567890" inputMode="tel" autoComplete="tel" />
                  <small style={{ color: "#5b6b8c" }}>Driver akan menghubungi nomor ini saat menjemput. Minimal 9 digit angka.</small>
                </div>
              </>
            )}
            {who === "me" && (
              <p className="qo-rider-note">Driver akan menjemputmu di titik jemput dan menghubungimu lewat akunmu.</p>
            )}
            {err && riderMode === "step" && <p className="qo-error" role="alert">{err}</p>}
            <button type="button" className="btn btn-order btn-block" onClick={riderDone}>Selesai</button>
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
            className="qo-dialog pv-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih voucher"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="qo-sheet-handle" aria-hidden="true" />
            <button type="button" className="qo-dialog-x" onClick={() => setPromoSheetOpen(false)} aria-label="Tutup">✕</button>
            <h2 className="qo-sheet-title">Voucher</h2>
            <Link href="/dashboard/promo/kode" className="pv-code-pill" onClick={() => setPromoSheetOpen(false)}>
              <span className="pv-code-badge" aria-hidden="true">
                <ServiceIcon name="percent" size={18} />
              </span>
              <span className="pv-code-text">Punya kode promo? Masukkin di sini, ya…</span>
              <ServiceIcon name="chevron" size={18} className="pv-code-chev" />
            </Link>
            {promoChecking && <p className="sheet-hint">Memeriksa voucher…</p>}
            {promoCheckFailed && (
              <p className="sheet-hint">Status pemakaian voucher belum bisa dicek — potongan akhir dihitung server saat memesan.</p>
            )}
            {promoAvailable.length > 0 && (
              <>
                <h3 className="pv-section-title">Tersedia buat {svc.name} — {svc.variant}</h3>
                {promoAvailable.map((item, idx) => (
                  <article key={item.promo.id} className="pv-card">
                    {idx === 0 && promoAvailable.length > 1 && (
                      <span className="pv-best">Paling hemat</span>
                    )}
                    <div className="pv-card-main">
                      <p className="pv-card-disc">{item.promo.bannerTitle}</p>
                      <p className="pv-card-sub">
                        {item.promo.serviceLabel} · {item.promo.validity}
                      </p>
                      <p className="pv-card-price">
                        {rupiah(total)} dicoret jadi <strong>{rupiah(item.totalAfter)}</strong>
                        {item.discount > 0 && ` · hemat ${rupiah(item.discount)}`}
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
                      {promoId === item.promo.id ? "Dipakai" : "Pakai"}
                    </button>
                  </article>
                ))}
              </>
            )}
            {promoUnavailable.length > 0 && (
              <>
                <h3 className="pv-section-title">Gak tersedia sekarang</h3>
                <p className="pv-section-sub">Voucher berikut gak berlaku buat layanan yang kamu pilih.</p>
                {promoUnavailable.map((item) => (
                  <article key={item.promo.id} className="pv-card pv-card--off">
                    <div className="pv-card-main">
                      <p className="pv-card-disc">{item.promo.bannerTitle}</p>
                      <p className="pv-card-sub">
                        {item.promo.serviceLabel} · {item.promo.validity}
                      </p>
                      {item.reason && <p className="pv-card-reason">{item.reason}</p>}
                    </div>
                  </article>
                ))}
              </>
            )}
            {promoAvailable.length === 0 && promoUnavailable.length === 0 && !promoChecking && (
              <p className="sheet-hint">Tidak ada voucher untuk layanan ini.</p>
            )}
          </div>
        </div>
      )}

      {/* ============ PEMILIH TITIK DI PETA (dari baris "Pilih dari peta") ============ */}
      {/* Langkah 1 tidak punya peta inline — ketuk peta di overlay ini
          untuk memilih titik jemput/tujuan (geocoding balik Nominatim).
          Menutup sendiri begitu titik dipilih atau dibatalkan. */}
      {mapPicker && (
        <div className="qo-map-picker" role="dialog" aria-modal="true" aria-label="Pilih dari peta">
          <div className="qo-map-picker-bar">
            <button type="button" className="btn btn-ghost" onClick={() => setMapPicker(null)}>Batal</button>
            <strong>Pilih titik {mapPicker === "pickup" ? "jemput" : "tujuan"}</strong>
            <span className="qo-map-picker-spacer" aria-hidden="true" />
          </div>
          <OrderMapPanel
            pickupPlace={pickupPlace}
            destPlace={destPlace}
            route={route}
            pickMode={mapPicker}
            onPickMode={(m) => { if (m === null) setMapPicker(null); }}
            onPlacePicked={(which, place) => { placePicked(which, place); setMapPicker(null); }}
            onTextPicked={(which, text) => { textPicked(which, text); setMapPicker(null); }}
            routePill={null}
            showTools={false}
            height="100%"
          />
          <p className="qo-map-picker-hint">Ketuk peta untuk memilih titik {mapPicker === "pickup" ? "jemput" : "tujuan"}.</p>
        </div>
      )}
    </div>
  );
}
