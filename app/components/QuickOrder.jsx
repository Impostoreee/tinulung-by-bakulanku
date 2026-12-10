"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah } from "../lib/fares";
import { routeBetween, locateMe } from "../lib/osm";
import { apiFetch, fetchMySession, formatDateTime } from "../lib/tinulung-api";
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

const STEPS = [
  { id: 1, title: "Rencanakan perjalanan" },
  { id: 2, title: "Untuk siapa" },
  { id: 3, title: "Kapan dijemput" },
  { id: 4, title: "Pilih layanan" },
];

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const WEEKDAYS_ID = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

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
// langkah 2 dan 3, seperti Uber yang selalu menampilkan ringkasan
// perjalanan di tiap layarnya.
function RouteMini({ pickup, dest, km, minutes }) {
  return (
    <div className="qo-route-mini">
      <p className="qo-route-mini-line">
        <span className="qo-route-mini-dot" aria-hidden="true" />
        <span className="qo-route-mini-text">{pickup} → {dest}</span>
      </p>
      <p className="qo-route-mini-meta">{kmText(km)} km{minutes ? ` · ±${minutes} menit` : ""}</p>
    </div>
  );
}

// Wizard pemesanan bertahap (pola langkah-demi-langkah ala Uber —
// yang ditiru hanya POLANYA, bukan merek/warna/teks/aset Uber).
// Tata letak per layar (observasi m.uber.com, 10 Des 2026):
//   - Peta OSM full-width di atas (~55% layar) + bottom sheet putih
//     di bawahnya; tombol kembali bundar di kiri atas peta, zoom +/−
//     di kanan tengah peta, atribusi OSM tetap terlihat.
//   - Langkah 1 "Rencanakan perjalanan" (layar "Plan your ride"):
//     dua kolom lokasi abu-abu (ikon titik/kotak), saran alamat,
//     chip "Sekarang"/"Untuk saya", tombol lokasi/peta.
//   - Langkah 2 "Untuk siapa" (dialog "Choose a rider"): bottom sheet
//     di atas overlay redup — "Saya" / "Pesan untuk orang lain".
//   - Langkah 3 "Kapan dijemput" (halaman penuh "When do you want to
//     be picked up?"): kolom tanggal (kalender) + jam (slot 10 menit),
//     toggle "Dijemput pukul"/"Tiba pukul", manfaat, "Lanjut"/"Hapus".
//   - Langkah 4 "Pilih layanan" (layar "Choose a ride"): kartu layanan
//     horizontal (ikon, nama + kapasitas, harga), chip jadwal/penumpang,
//     baris cara bayar, tombol pesan full-width.
// Semua state hidup di komponen ini, jadi isian BERTAHAN saat pindah
// langkah maju/mundur. Tarif & rumus TIDAK berubah: total tampil saja
// (tanpa /km), dihitung totalFare yang sama. Order dibuat lewat
// POST /api/tinulung/orders; order biasa lalu dispatch + arah ke
// /dashboard/pesanan, order terjadwal TIDAK dispatch dan menampilkan
// panel konfirmasi di tempat. Tanpa tempat tersimpan (saved places) di v1.
// Props: showOrderOptions (filter kategori + jarak perkiraan, hanya bila
// tanpa initialService) dan initialService (id layanan dari ubin Beranda).
export default function QuickOrder({ showOrderOptions = true, initialService = null }) {
  const groupIds = TILE_GROUPS[initialService] || null;
  const initialSvcId = groupIds ? groupIds[0] : "hemat";

  const [step, setStep] = useState(1);
  // Langkah tertinggi yang pernah dicapai — indikator hanya membuka
  // langkah yang sudah pernah dicapai (bukan me-reset ke 1 saat kembali).
  const [maxStep, setMaxStep] = useState(1);
  // Bila chip "Sekarang" ditekan dari langkah 1, "Lanjut"/"Kembali" di
  // langkah 3 kembali ke langkah 1 (bukan maju ke langkah 4).
  const [returnStep, setReturnStep] = useState(null);
  const [pickup, setPickup] = useState("");
  const [dest, setDest] = useState("");
  const [pickupPlace, setPickupPlace] = useState(null);
  const [destPlace, setDestPlace] = useState(null);
  const [route, setRoute] = useState(null);
  const [auto, setAuto] = useState({ status: "idle", km: null, minutes: null });
  const [km, setKm] = useState(5);
  const [svcId, setSvcId] = useState(initialSvcId);
  const [category, setCategory] = useState("all");
  const [pay, setPay] = useState("Tunai");
  const [payOpen, setPayOpen] = useState(false);
  const [pickMode, setPickMode] = useState(null);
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
  // Tarif baru pasti setelah rute jemput→tujuan terhitung; sebelumnya
  // yang tampil adalah tarif jarak contoh.
  const fareIsEstimate = auto.status !== "ok";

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
        if (!cancelled) return;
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
        setMaxStep(4);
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

  // Kalender: sel-sel tanggal bulan yang ditampilkan (mulai Senin).
  function calCells() {
    const y = calMonth.getFullYear();
    const m = calMonth.getMonth();
    const offset = (new Date(y, m, 1).getDay() + 6) % 7;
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
      // panel konfirmasi di tempat.
      setSubmitting(false);
      setScheduledOrder({
        id: orderId,
        when: schedDt.toISOString(),
        serviceLabel: `${svc.name} — ${svc.variant}`,
        total,
      });
      return;
    }
    // Order biasa: cari driver, lalu arahkan ke layar tunggu SEARCHING.
    const disp = await apiFetch("/dispatch", { method: "POST", body: { order_id: orderId } });
    setSubmitting(false);
    if (!disp.ok) {
      setErr(`${friendlyError(disp)} Pesananmu sudah dibuat — buka halaman Pesanan untuk melihat statusnya.`);
      return;
    }
    window.location.href = "/dashboard/pesanan";
  }

  // ---- Navigasi langkah ----
  function goNext() {
    setErr("");
    const next = Math.min(4, step + 1);
    setMaxStep((m) => Math.max(m, next));
    setStep(next);
  }
  function goBack() {
    setErr("");
    setStep((s) => Math.max(1, s - 1));
  }
  function jumpToStep(n) {
    setErr("");
    setStep(n);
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
            <p>Jarak: {kmText(km)} km{auto.minutes ? ` · ±${auto.minutes} menit` : ""}</p>
            <p>Total ongkir: {rupiah(scheduledOrder.total)}</p>
            <p>Cara bayar: {pay}</p>
            {who === "other" && <p>Penumpang: {guestName.trim()} ({guestPhone.trim()})</p>}
          </div>
          <Link className="btn btn-order btn-block" href="/dashboard/pesanan">Lihat Pesanan</Link>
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
      {/* Indikator progres — sticky di bawah header supaya tidak
          terpotong saat digulir; hanya membuka langkah yang sudah
          pernah dicapai (maxStep), bukan me-reset saat kembali. */}
      <div className="qo-steps-bar">
        <ol className="qo-steps" aria-label="Langkah pemesanan">
          {STEPS.map((s) => (
            <li key={s.id} className={s.id === step ? "current" : s.id < step ? "done" : ""}>
              <button
                type="button"
                disabled={s.id > maxStep}
                onClick={() => jumpToStep(s.id)}
                aria-current={s.id === step ? "step" : undefined}
              >
                <span className="qo-step-num" aria-hidden="true">{s.id}</span>
                <span className="qo-step-title">{s.title}</span>
              </button>
            </li>
          ))}
        </ol>
        <p className="qo-step-count">Langkah {step} dari 4 — {STEPS[step - 1].title}</p>
      </div>

      {/* Peta OSM full-width (~55% layar) — tampil di langkah 1, 2,
          dan 4; langkah 3 adalah halaman penuh tanpa peta. Tombol
          kembali bundar di kiri atas peta, zoom +/− di kanan tengah
          (diatur CSS), atribusi OSM tetap terlihat di kanan bawah. */}
      {step !== 3 && (
        <div className="qo-map">
          <OrderMapPanel
            pickupPlace={pickupPlace}
            destPlace={destPlace}
            route={route}
            pickMode={step === 1 ? pickMode : null}
            onPickMode={step === 1 ? setPickMode : () => {}}
            onPlacePicked={placePicked}
            onTextPicked={textPicked}
            routePill={null}
            height={380}
          />
          {step === 1 ? (
            <Link className="qo-map-back" href="/beranda" aria-label="Kembali ke Beranda">
              <ServiceIcon name="back" size={22} />
            </Link>
          ) : step === 4 ? (
            <button type="button" className="qo-map-back" onClick={goBack} aria-label="Kembali ke langkah sebelumnya">
              <ServiceIcon name="back" size={22} />
            </button>
          ) : null}
          {step === 4 && (
            <div className="qo-callouts">
              <button
                type="button"
                onClick={() => { setFocusTarget("pickup"); setStep(1); }}
              >
                <ServiceIcon name="pin" size={14} /> Dari {pickup || "titik jemput"}
              </button>
              <button
                type="button"
                onClick={() => { setFocusTarget("dest"); setStep(1); }}
              >
                <ServiceIcon name="pin" size={14} /> Ke {dest || "tujuan"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ============ LANGKAH 1 — Rencanakan perjalanan ============ */}
      {step === 1 && (
        <div className="sheet qo-sheet">
          <span className="qo-sheet-handle" aria-hidden="true" />
          <h2 className="qo-sheet-title">Rencanakan perjalanan</h2>
          <p className="sheet-sub">Pilih lokasi jemput dan tujuan Anda</p>
          <p className="region-label"><span className="inline-icon"><ServiceIcon name="pin" size={18} /></span>Karesidenan Madiun</p>
          <AddressInput label="Titik jemput" icon="dot" inputRef={pickupInputRef} ariaLabel="Titik jemput" value={pickup} onChange={(v) => { setPickup(v); setPickupPlace(null); }} onSelect={(p) => placePicked("pickup", p)} placeholder="Alun-Alun Ponorogo" />
          <div className="qo-loc-actions">
            <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "pickup" ? null : "pickup")}>
              <ServiceIcon name="pin" size={16} /> Pilih dari peta
            </button>
            <button type="button" className="pick-map-btn" onClick={useMyLocation} disabled={locating}>
              <ServiceIcon name="target" size={16} /> {locating ? "Mendeteksi lokasi…" : "Pakai lokasi saya"}
            </button>
          </div>
          <AddressInput label="Tujuan: Mau kemana?" icon="square" inputRef={destInputRef} ariaLabel="Tujuan" value={dest} onChange={(v) => { setDest(v); setDestPlace(null); }} onSelect={(p) => placePicked("dest", p)} placeholder="Stasiun Madiun" />
          <div className="qo-loc-actions">
            <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "dest" ? null : "dest")}>
              <ServiceIcon name="pin" size={16} /> Pilih dari peta
            </button>
          </div>
          <WhenWhoChips
            whenLabel={whenChipLabel}
            whoLabel={whoChipLabel}
            onWhen={() => openSchedule(1)}
            onWho={() => setRiderOverlay(true)}
          />
          {auto.status === "loading" && <p className="sheet-hint">Menghitung jarak dari rute…</p>}
          {auto.status === "ok" && <p className="sheet-hint">Jarak dihitung otomatis dari rute: {kmText(auto.km)} km · ±{auto.minutes} menit. Tarif pasti dihitung dari jarak ini.</p>}
          {auto.status === "failed" && <p className="sheet-hint">Jarak otomatis belum tersedia — tarif memakai jarak contoh {kmText(km)} km. Coba pilih titik lain dari saran atau peta.</p>}
          {auto.status === "idle" && <p className="sheet-hint">Tarif memakai jarak contoh {kmText(km)} km — isi jemput &amp; tujuan untuk tarif pasti dari jarak sebenarnya.</p>}
          {step1Hint && <p className="qo-error" role="alert">{step1Hint}</p>}
          <button type="button" className="btn btn-order btn-block" onClick={goNext} disabled={!step1Ready}>Lanjut</button>
        </div>
      )}

      {/* ============ LANGKAH 3 — Kapan dijemput (halaman penuh) ============ */}
      {step === 3 && (
        <div className="qo-schedule">
          <button type="button" className="btn btn-ghost qo-back-btn" onClick={scheduleBack}>
            <ServiceIcon name="back" size={18} /> Kembali
          </button>
          <h2 className="qo-sheet-title">Kapan dijemput?</h2>
          <RouteMini pickup={pickup} dest={dest} km={km} minutes={auto.minutes} />
          <div className="pill-tabs" role="group" aria-label="Kapan dijemput" style={{ marginTop: "1rem" }}>
            <button type="button" className="pill-tab" aria-pressed={when === "now"} onClick={() => { setWhen("now"); setDateOpen(false); setTimeOpen(false); }}>
              <ServiceIcon name="bolt" size={16} /> Sekarang
            </button>
            <button type="button" className="pill-tab" aria-pressed={when === "scheduled"} onClick={() => setWhen("scheduled")}>
              <ServiceIcon name="clock" size={16} /> Jadwalkan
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
              <button
                type="button"
                className={`qo-datetime-field${dateOpen ? " active" : ""}`}
                onClick={() => { setWhen("scheduled"); setDateOpen((v) => !v); setTimeOpen(false); }}
                aria-expanded={dateOpen}
              >
                <span className="qo-dt-icon"><ServiceIcon name="clock" size={20} /></span>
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
                      onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}
                    >
                      <ServiceIcon name="back" size={18} />
                    </button>
                    <strong>{MONTHS_ID[calMonth.getMonth()]} {calMonth.getFullYear()}</strong>
                    <button
                      type="button"
                      aria-label="Bulan berikutnya"
                      disabled={calMonth >= maxMonthStart}
                      onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}
                    >
                      <ServiceIcon name="chevron" size={18} />
                    </button>
                  </div>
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
                    onClick={() => { setWhen("now"); setSchedDate(""); setSchedTime(""); setDateOpen(false); }}
                  >
                    Sekarang
                  </button>
                </div>
              )}
              <button
                type="button"
                className={`qo-datetime-field${timeOpen ? " active" : ""}`}
                onClick={() => { setWhen("scheduled"); setTimeOpen((v) => !v); setDateOpen(false); }}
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
              <p className="sheet-hint">Jadwal paling jauh 30 hari ke depan. Driver baru dicari mendekati jam penjemputan — order terjadwal tidak langsung dicarikan driver.</p>
            </>
          )}
          {when === "now" && (
            <p className="sheet-hint">Driver langsung dicari begitu kamu menekan &quot;Pesan&quot; di langkah terakhir.</p>
          )}
          <div className="qo-benefits">
            <div className="qo-benefit">
              <ServiceIcon name="shield" size={22} />
              <div><strong>Bisa dibatalkan</strong><p>Order terjadwal bisa dibatalkan dari halaman Pesanan sebelum driver dicari.</p></div>
            </div>
            <div className="qo-benefit">
              <ServiceIcon name="tag" size={22} />
              <div><strong>Tarif terkunci</strong><p>Total tarif dihitung dari jarak rute dan tidak berubah setelah dipesan.</p></div>
            </div>
            <div className="qo-benefit">
              <ServiceIcon name="clock" size={22} />
              <div><strong>Driver dicari mendekati jadwal</strong><p>Driver dicari saat jadwal penjemputan hampir tiba.</p></div>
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

          {auto.status === "loading" ? (
            <div className="qo-skeleton" aria-label="Memuat pilihan layanan">
              <span /><span /><span />
            </div>
          ) : (
            <div className="qo-rides" role="group" aria-label="Pilih layanan">
              {visibleServices.map((s) => {
                const fare = totalFare(s, km);
                const overLimit = s.id === "dhemat" && km > 15;
                const unavailable = Boolean(s.comingSoon || overLimit);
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
                    <span className="qo-ride-price">{s.comingSoon ? <small>Tarif menyusul</small> : rupiah(fare)}</span>
                  </button>
                );
              })}
            </div>
          )}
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
          {err && <p className="qo-error" role="alert">{err}</p>}
          <div className="qo-nav">
            <button type="button" className="btn btn-ghost" onClick={goBack} disabled={submitting}>Kembali</button>
            {selectedUnavailable ? (
              <button type="button" className="btn qo-order-off" style={{ flex: 1 }} disabled>
                {`${svc.name} tidak tersedia`}
              </button>
            ) : (
              <button type="button" className="btn btn-order" style={{ flex: 1 }} onClick={submitOrder} disabled={submitting}>
                {submitting ? "Membuat pesanan…" : `Pesan ${svc.name} · ${rupiah(total)}`}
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
            <RouteMini pickup={pickup} dest={dest} km={km} minutes={auto.minutes} />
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
              <p className="sheet-hint">Driver akan menjemputmu di titik jemput dan menghubungimu lewat akunmu.</p>
            )}
            {err && riderMode === "step" && <p className="qo-error" role="alert">{err}</p>}
            <button type="button" className="btn btn-order btn-block" onClick={riderDone}>Selesai</button>
          </div>
        </div>
      )}
    </div>
  );
}
