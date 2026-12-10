"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah } from "../lib/fares";
import { routeBetween, osmDirectionsUrl, locateMe } from "../lib/osm";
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

// Wizard pemesanan bertahap (pola langkah-demi-langkah ala Uber —
// yang ditiru hanya POLANYA, bukan merek/warna/teks/aset Uber):
//   1 Rencanakan perjalanan — peta OSM + jemput/tujuan + jarak OSRM.
//   2 Untuk siapa — saya / orang lain (nama + HP penumpang).
//   3 Kapan dijemput — sekarang / jadwalkan (maks 30 hari ke depan).
//   4 Pilih layanan — ringkasan rute + peta rute + layanan + bayar.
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
  const [pickMode, setPickMode] = useState(null);
  const [locating, setLocating] = useState(false);

  // Langkah 2 — untuk siapa.
  const [who, setWho] = useState("me");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  // Langkah 3 — kapan dijemput.
  const [when, setWhen] = useState("now");
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("");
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
  const routePill =
    auto.status === "ok" ? `${kmText(auto.km)} km ~${auto.minutes} menit` : null;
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
        setSessionKnown(Boolean(user));
        setNeedsLogin((prev) => (user ? false : prev));
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  function placePicked(which, place) {
    if (which === "pickup") {
      setPickup(place.short);
      setPickupPlace(place);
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
  // Gabungkan tanggal + jam pilihan menjadi Date lokal (null bila belum lengkap).
  function scheduledDateTime() {
    if (when !== "scheduled" || !schedDate || !schedTime) return null;
    const dt = new Date(`${schedDate}T${schedTime}:00`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const schedDt = scheduledDateTime();
  const step3Ready = when === "now" || (schedDt && schedDt > new Date() && schedDate >= todayStr && schedDate <= maxDateStr);
  const step3Hint = when === "scheduled" && !step3Ready
    ? "Pilih tanggal (hari ini sampai 30 hari ke depan) dan jam yang masih di masa depan."
    : null;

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
        setErr("Sesi kamu sudah habis atau belum masuk. Masuk dulu, lalu tekan \"Pesan sekarang\" lagi — isianmu tetap tersimpan.");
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

  function goNext() {
    setErr("");
    setStep((s) => Math.min(4, s + 1));
  }
  function goBack() {
    setErr("");
    setStep((s) => Math.max(1, s - 1));
  }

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
    <div className="order-nujek">
      {/* Indikator progres langkah — ketuk langkah sebelumnya untuk kembali. */}
      <ol className="qo-steps" aria-label="Langkah pemesanan">
        {STEPS.map((s) => (
          <li key={s.id} className={s.id === step ? "current" : s.id < step ? "done" : ""}>
            <button
              type="button"
              disabled={s.id > step}
              onClick={() => { setErr(""); setStep(s.id); }}
              aria-current={s.id === step ? "step" : undefined}
            >
              <span className="qo-step-num" aria-hidden="true">{s.id}</span>
              <span className="qo-step-title">{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="qo-step-count">Langkah {step} dari 4 — {STEPS[step - 1].title}</p>

      {/* ============ LANGKAH 1 — Rencanakan perjalanan ============ */}
      {step === 1 && (
        <>
          <OrderMapPanel
            pickupPlace={pickupPlace}
            destPlace={destPlace}
            route={route}
            pickMode={pickMode}
            onPickMode={setPickMode}
            onPlacePicked={placePicked}
            onTextPicked={textPicked}
            routePill={routePill}
          />
          <div className="sheet order-sheet">
            <h2>Mau ke mana?</h2>
            <p className="sheet-sub">Pilih lokasi jemput dan tujuan Anda</p>
            <p className="region-label"><span className="inline-icon"><ServiceIcon name="pin" size={18} /></span>Karesidenan Madiun</p>
            <AddressInput label="Titik jemput" value={pickup} onChange={(v) => { setPickup(v); setPickupPlace(null); }} onSelect={(p) => placePicked("pickup", p)} placeholder="Alun-Alun Ponorogo" />
            <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "pickup" ? null : "pickup")}>
              <ServiceIcon name="pin" size={16} /> Pilih dari peta
            </button>
            <button type="button" className="pick-map-btn" onClick={useMyLocation} disabled={locating} style={{ marginLeft: "1rem" }}>
              <ServiceIcon name="target" size={16} /> {locating ? "Mendeteksi lokasi…" : "Pakai lokasi saya"}
            </button>
            <AddressInput label="Tujuan: Mau kemana?" value={dest} onChange={(v) => { setDest(v); setDestPlace(null); }} onSelect={(p) => placePicked("dest", p)} placeholder="Stasiun Madiun" />
            <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "dest" ? null : "dest")}>
              <ServiceIcon name="pin" size={16} /> Pilih dari peta
            </button>
            <a className="btn btn-ghost" href={osmDirectionsUrl(pickupPlace, destPlace)} target="_blank" rel="noreferrer">Buka Rute di OpenStreetMap ↗</a>
            {auto.status === "loading" && <p className="sheet-hint">Menghitung jarak dari rute…</p>}
            {auto.status === "ok" && <p className="sheet-hint">Jarak dihitung otomatis dari rute: {kmText(auto.km)} km · ±{auto.minutes} menit. Tarif pasti dihitung dari jarak ini.</p>}
            {auto.status === "failed" && <p className="sheet-hint">Jarak otomatis belum tersedia — tarif memakai jarak contoh {kmText(km)} km. Coba pilih titik lain dari saran atau peta.</p>}
            {auto.status === "idle" && <p className="sheet-hint">Tarif memakai jarak contoh {kmText(km)} km — isi jemput &amp; tujuan untuk tarif pasti dari jarak sebenarnya.</p>}
            {step1Hint && <p className="qo-error" role="alert">{step1Hint}</p>}
            <button type="button" className="btn btn-order btn-block" onClick={goNext} disabled={!step1Ready}>Lanjut</button>
          </div>
        </>
      )}

      {/* ============ LANGKAH 2 — Untuk siapa ============ */}
      {step === 2 && (
        <div className="sheet order-sheet">
          <h2>Untuk siapa?</h2>
          <p className="sheet-sub">Pesanan ini untuk kamu sendiri atau untuk orang lain?</p>
          <div className="pill-tabs" role="group" aria-label="Untuk siapa">
            <button type="button" className="pill-tab" aria-pressed={who === "me"} onClick={() => setWho("me")}>
              <ServiceIcon name="user" size={16} /> Saya
            </button>
            <button type="button" className="pill-tab" aria-pressed={who === "other"} onClick={() => setWho("other")}>
              <ServiceIcon name="user" size={16} /> Untuk orang lain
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
          {step2Hint && <p className="qo-error" role="alert">{step2Hint}</p>}
          <div className="qo-nav">
            <button type="button" className="btn btn-ghost" onClick={goBack}>Kembali</button>
            <button type="button" className="btn btn-order" onClick={goNext} disabled={!step2Ready}>Lanjut</button>
          </div>
        </div>
      )}

      {/* ============ LANGKAH 3 — Kapan dijemput ============ */}
      {step === 3 && (
        <div className="sheet order-sheet">
          <h2>Kapan dijemput?</h2>
          <p className="sheet-sub">Dijemput sekarang atau dijadwalkan dulu?</p>
          <div className="pill-tabs" role="group" aria-label="Kapan dijemput">
            <button type="button" className="pill-tab" aria-pressed={when === "now"} onClick={() => setWhen("now")}>
              <ServiceIcon name="bolt" size={16} /> Sekarang
            </button>
            <button type="button" className="pill-tab" aria-pressed={when === "scheduled"} onClick={() => setWhen("scheduled")}>
              <ServiceIcon name="clock" size={16} /> Jadwalkan
            </button>
          </div>
          {when === "scheduled" && (
            <>
              <div className="field">
                <label htmlFor="qo-sched-date">Tanggal penjemputan</label>
                <input id="qo-sched-date" type="date" min={todayStr} max={maxDateStr} value={schedDate} onChange={(e) => setSchedDate(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="qo-sched-time">Jam penjemputan</label>
                <input id="qo-sched-time" type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} />
              </div>
              <p className="sheet-hint">Jadwal paling jauh 30 hari ke depan. Driver baru dicari mendekati jam penjemputan — order terjadwal tidak langsung dicarikan driver.</p>
            </>
          )}
          {when === "now" && (
            <p className="sheet-hint">Driver langsung dicari begitu kamu menekan &quot;Pesan sekarang&quot; di langkah terakhir.</p>
          )}
          {step3Hint && <p className="qo-error" role="alert">{step3Hint}</p>}
          <div className="qo-nav">
            <button type="button" className="btn btn-ghost" onClick={goBack}>Kembali</button>
            <button type="button" className="btn btn-order" onClick={goNext} disabled={!step3Ready}>Lanjut</button>
          </div>
        </div>
      )}

      {/* ============ LANGKAH 4 — Pilih layanan ============ */}
      {step === 4 && (
        <>
          <OrderMapPanel
            pickupPlace={pickupPlace}
            destPlace={destPlace}
            route={route}
            pickMode={null}
            onPickMode={() => {}}
            onPlacePicked={() => {}}
            onTextPicked={() => {}}
            routePill={routePill}
            height={200}
          />
          <div className="sheet order-sheet">
            <h2>Pilih layanan</h2>
            <div className="qo-summary">
              <p><strong>{pickup} → {dest}</strong></p>
              <p>{kmText(km)} km{auto.minutes ? ` · ±${auto.minutes} menit` : ""}{fareIsEstimate ? " (jarak contoh)" : ""}</p>
              <p>{who === "other" ? `Penumpang: ${guestName.trim()} (${guestPhone.trim()})` : "Penumpang: Saya"}</p>
              <p>{when === "scheduled" && schedDt ? `Dijemput: ${formatDateTime(schedDt.toISOString())}` : "Dijemput: Sekarang"}</p>
            </div>

            {/* Filter kategori + jarak perkiraan: hanya bila semua layanan
                tampil (tanpa initialService) dan showOrderOptions aktif —
                sama seperti sebelumnya. Dengan kelompok ubin, jarak
                memakai rute OSRM dari langkah 1. */}
            {!groupIds && showOrderOptions && (
              <div className="field" style={{ marginTop: "1rem" }}>
                <span className="field-label" id="qo-cat-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>Kategori layanan</span>
                <div className="pill-tabs" role="group" aria-labelledby="qo-cat-label">
                  {CATEGORIES.map((c) => (
                    <button type="button" key={c.id} className="pill-tab" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.label}</button>
                  ))}
                </div>
              </div>
            )}
            {!groupIds && showOrderOptions && (
              <div className="field"><label>Jarak perkiraan (km)</label>
                <div className="chips">{DISTANCES.map((d) => (<button type="button" key={d} className={`chip${km === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
                {auto.status === "ok" && <small style={{ color: "#274ba7", fontWeight: 600 }}>Jarak dihitung otomatis dari rute: {kmText(auto.km)} km · ±{auto.minutes} menit</small>}
                {auto.status === "failed" && <small style={{ color: "#5b6b8c" }}>Jarak otomatis belum tersedia, tarif memakai jarak contoh di atas.</small>}
              </div>
            )}
            {groupIds && auto.status === "failed" && (
              <p className="sheet-hint">Jarak otomatis belum tersedia — tarif memakai jarak contoh {kmText(km)} km.</p>
            )}

            <div className="svc-list">
              {visibleServices.map((s) => (
                <button key={s.id} type="button" className="svc-row" aria-pressed={s.id === svcId} onClick={() => setSvcId(s.id)}>
                  <span className="svc-row-icon tint-blue"><ServiceIcon name={SERVICE_ICON[s.id]} size={26} /></span>
                  <span className="svc-row-body">
                    <span className="svc-row-name">{s.name}</span>
                    <span className="svc-row-variant">{s.variant}</span>
                    <span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia"}</span>
                    {s.meta && <span className="svc-row-meta">{s.meta}</span>}
                  </span>
                  <span className="svc-row-price">{s.comingSoon ? <small>Tarif menyusul</small> : rupiah(totalFare(s, km))}</span>
                  <span className="svc-row-chev"><ServiceIcon name="chevron" size={22} /></span>
                </button>
              ))}
            </div>
            {svcId === "dhemat" && km > 15 && (
              <p className="qo-error" role="alert">Delivery Hemat hanya untuk jarak maks. 15 km. Untuk jarak {kmText(km)} km, pilih Delivery Motor.</p>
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
            <div className="field" style={{ marginTop: "1rem" }}>
              <span className="field-label" id="qo-pay-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>Cara bayar</span>
              <div className="pill-tabs" role="group" aria-labelledby="qo-pay-label">
                {PAYMENTS.map((p) => (
                  <button type="button" key={p} className="pill-tab" aria-pressed={pay === p} onClick={() => setPay(p)}>{p}</button>
                ))}
              </div>
            </div>
            <div className="total-box" style={{ marginTop: "1rem" }}>
              <div><p>Total estimasi</p><div className="amt">{svc.comingSoon ? "Segera" : rupiah(total)}</div><p>{svc.name} · {svc.variant} · jarak {kmText(km)} km{ fareIsEstimate ? " (contoh)" : "" } : {svc.comingSoon ? "tarif menyusul, belum bisa dipesan." : "total sudah termasuk seluruh biaya perjalanan."}</p></div>
            </div>

            {(needsLogin || sessionKnown === false) && (
              <div className="qo-login" role="alert">
                <p><strong>Masuk dulu untuk memesan</strong></p>
                <p>Pesanan butuh akun Tinulung. Isianmu tetap tersimpan — masuk dulu, lalu tekan &quot;Pesan sekarang&quot; lagi.</p>
                <div className="qo-nav">
                  <Link className="btn" href="/masuk">Masuk</Link>
                  <Link className="btn btn-ghost" href="/daftar">Daftar</Link>
                </div>
              </div>
            )}
            {err && <p className="qo-error" role="alert">{err}</p>}
            <div className="qo-nav">
              <button type="button" className="btn btn-ghost" onClick={goBack} disabled={submitting}>Kembali</button>
              {svc.comingSoon ? (
                <span className="btn btn-order" style={{ opacity: 0.55, cursor: "not-allowed", flex: 1, textAlign: "center" }}>Belum bisa dipesan</span>
              ) : (
                <button type="button" className="btn btn-order" style={{ flex: 1 }} onClick={submitOrder} disabled={submitting}>
                  {submitting ? "Membuat pesanan…" : `Pesan sekarang · ${svc.name} ${svc.variant} · ${rupiah(total)}`}
                </button>
              )}
            </div>
            <Link className="btn btn-ghost btn-block" href="/form-pemesanan">Pakai di Form ↓</Link>
          </div>
        </>
      )}
    </div>
  );
}
