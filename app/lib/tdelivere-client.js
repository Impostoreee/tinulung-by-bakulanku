// Klien T-Delivere (Paket C) — varian, kelayakan, quote tarif,
// submit order sungguhan, dan draft lokal. Pola order PERSIS
// QuickOrder.jsx / TFoodShop.jsx: POST /api/tinulung/orders lewat
// apiFetch, idempotency_key sidik jari isi material (jarak/durasi
// di luar sidik jari), lalu POST /api/tinulung/dispatch sesudah
// order tercipta. JANGAN ubah API/server dari sini.
//
// Field yang BENAR-BENAR diterima server (app/api/tinulung/orders/
// route.js, dibaca 11 Des 2026): service_type (id layanan langsung
// diterima resolveServiceKey) + variant, pickup_address/lat/lng,
// destination_address/lat/lng, stops[{address,lat,lng}] maks 5,
// distance_km, duration_min, payment_method "Tunai"|"QRIS"|"Saldo",
// guest_name + guest_phone (wajib berpasangan, HP min. 9 digit),
// scheduled_at, package_weight_kg, store_name, shopping_list,
// goods_estimate, food_order, promo_id, idempotency_key.
//
// BATAS SERVER (jujur, jangan dikarang):
// - Tidak ada field penerima, catatan umum, ukuran/dimensi paket,
//   atau kode terima. Penerima nama+HP dipetakan ke
//   guest_name/guest_phone (semantik server: order untuk orang
//   lain; tampil di detail order sebagai penerima; nomor dimasker
//   serializer). Bila nama/HP tidak berpasangan, keduanya TIDAK
//   dikirim sebagai guest (server menolak pasangan pincang) dan
//   ditulis terbaca di akhir destination_address.
// - Catatan paket/penerima, label ukuran, dan penanda kode terima
//   ditempel terbaca di akhir destination_address — satu-satunya
//   teks order yang pasti dilihat driver (shopping_list tersimpan
//   tapi tidak dirender UI mana pun saat ini). Kode terima TIDAK
//   dibuat/diverifikasi server; yang terkirim hanya penanda bahwa
//   pelanggan mengaktifkannya.
// - package_weight_kg diterima + disimpan untuk semua varian, tapi
//   server hanya menegakkan batas berat dhemat (maks 5 kg). Batas
//   berat varian lain ditegakkan klien lewat eligibleServices().
// - Batas jarak ditegakkan server per varian (DISTANCE_LIMIT).
import { apiFetch } from "./tinulung-api";
import { fetchFareQuotes, quoteKey } from "./fare-quote-client";
import { idempotencyKeyForIntent } from "./tinulung-order-guard";
import { rupiah } from "./services-public";

// Helper rupiah bersama sudah ada (services-public.js); alias ini
// supaya pemanggil Paket C tidak perlu tahu asalnya.
export const formatRupiah = rupiah;

// 9 varian T-Delivere. variant = nama varian resmi katalog publik
// (services-public.js) supaya resolveServiceKey server cocok.
// maxWeightKg/maxDistanceKm = batas kelayakan klien (dhemat 5/15,
// dmotor 20/300, dmobil 100/300, dpickup 1000/500, dbox 800/500,
// dvan 720/500, dcde 2200/500, dcdd 4000/500, dfuso 8000/500).
export const TDV_SERVICES = [
  { id: "dhemat", variant: "Delivery Hemat", maxWeightKg: 5, maxDistanceKm: 15 },
  { id: "dmotor", variant: "Delivery Motor", maxWeightKg: 20, maxDistanceKm: 300 },
  { id: "dmobil", variant: "Delivery Mobil", maxWeightKg: 100, maxDistanceKm: 300 },
  { id: "dpickup", variant: "Pickup", maxWeightKg: 1000, maxDistanceKm: 500 },
  { id: "dbox", variant: "Small Box", maxWeightKg: 800, maxDistanceKm: 500 },
  { id: "dvan", variant: "Van", maxWeightKg: 720, maxDistanceKm: 500 },
  { id: "dcde", variant: "Engkel (CDE)", maxWeightKg: 2200, maxDistanceKm: 500 },
  { id: "dcdd", variant: "CDD", maxWeightKg: 4000, maxDistanceKm: 500 },
  { id: "dfuso", variant: "Fuso", maxWeightKg: 8000, maxDistanceKm: 500 },
];

export function findTdvService(serviceId) {
  return TDV_SERVICES.find((s) => s.id === serviceId) || null;
}

// Kelayakan 9 varian untuk jarak + berat saat ini:
// { [id]: { ok, reason } }, reason "distance" | "weight" | null.
// Jarak dinilai lebih dulu bila keduanya melampaui batas. Nilai
// null/bukan angka = belum diketahui, tidak menggugurkan varian
// (UI menampilkan status menghitung, server tetap memutuskan).
export function eligibleServices({ distanceKm = null, weightKg = null } = {}) {
  const km = distanceKm == null ? null : Number(distanceKm);
  const kg = weightKg == null ? null : Number(weightKg);
  const out = {};
  for (const svc of TDV_SERVICES) {
    if (km != null && Number.isFinite(km) && km > svc.maxDistanceKm) {
      out[svc.id] = { ok: false, reason: "distance" };
    } else if (kg != null && Number.isFinite(kg) && kg > svc.maxWeightKg) {
      out[svc.id] = { ok: false, reason: "weight" };
    } else {
      out[svc.id] = { ok: true, reason: null };
    }
  }
  return out;
}

// Quote 9 varian untuk satu jarak lewat fare-quote-client yang ada
// (POST /api/tinulung/fare-quote; rumus tarif tidak ada di klien).
// Respons server per item: total = tarif perjalanan, app_fee =
// Rp2.000, total_with_app_fee = total + app_fee. Di sini:
//   fares[id]  = tarif perjalanan (dasar voucher/poin, TANPA jasa)
//   quotes[id] = total termasuk jasa (yang dibayar, sebelum voucher)
// Jasa TIDAK ditambahkan lagi di klien — jangan dobel.
// Varian tidak tersedia (jarak melewati batas/tanpa tarif) ->
// quotes/fares null + reasons[id] dari server. Jarak dibulatkan
// 0,1 km, sama dengan distance_km yang dikirim saat order.
export async function fetchQuotes(distanceKm) {
  const km = Math.round(Number(distanceKm) * 10) / 10;
  const quotes = {};
  const fares = {};
  const reasons = {};
  if (!Number.isFinite(km) || km <= 0) {
    for (const svc of TDV_SERVICES) {
      quotes[svc.id] = null;
      fares[svc.id] = null;
      reasons[svc.id] = "invalid_distance";
    }
    return { quotes, fares, reasons };
  }
  const map = await fetchFareQuotes(
    TDV_SERVICES.map((svc) => ({ service: svc.id, km })),
  );
  for (const svc of TDV_SERVICES) {
    const q = map.get(quoteKey(svc.id, km));
    if (q && q.available && q.total != null) {
      fares[svc.id] = q.total;
      quotes[svc.id] = q.totalWithAppFee ?? q.total + (q.appFee ?? 0);
      reasons[svc.id] = null;
    } else {
      fares[svc.id] = null;
      quotes[svc.id] = null;
      reasons[svc.id] = q?.reason ?? "unavailable";
    }
  }
  return { quotes, fares, reasons };
}

// Masker nomor HP untuk tampilan ringkasan (server punya maskPhone
// sendiri di tinulung-helpers.js, tapi itu modul server — jangan
// diimpor ke bundle klien). "081234567890" -> "0812****890".
export function maskPhone(phone) {
  if (phone == null) return "";
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length < 8) return digits ? "****" : "";
  return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
}

// ---- Draft lokal (perangkat ini saja, bukan tersimpan di server) ----
const DRAFT_KEY = "tinulung-tdelivere-draft";

export function saveDraft(draft) {
  try {
    if (draft == null) {
      localStorage.removeItem(DRAFT_KEY);
      return;
    }
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch { /* penyimpanan penuh/diblokir: abaikan, draft bukan data order */ }
}

export function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* abaikan */ }
}

// ---- Alamat terakhir lokal (perangkat ini saja) ----
// Alamat yang dipilih pengguna disimpan supaya "Alamat terakhir"
// terisi walau belum ada riwayat order server. Maks 8, tanpa
// duplikat (alamat+koordinat sama), terbaru di depan.
const RECENT_KEY = "tinulung-tdelivere-recent-places";
const RECENT_MAX = 8;

export function loadRecentPlaces() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((p) => {
        const lat = Number(p?.lat);
        const lng = Number(p?.lng ?? p?.lon);
        const address = String(p?.address || p?.label || "").trim();
        if (!address || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return { address, label: String(p?.label || address), lat, lng };
      })
      .filter(Boolean)
      .slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

export function saveRecentPlace(place) {
  const lat = Number(place?.lat);
  const lng = Number(place?.lng ?? place?.lon);
  const address = String(place?.address || place?.label || "").trim();
  if (!address || !Number.isFinite(lat) || !Number.isFinite(lng)) return loadRecentPlaces();
  const key = `${address}|${lat.toFixed(5)}|${lng.toFixed(5)}`;
  const next = [
    { address, label: String(place?.label || address), lat, lng },
    ...loadRecentPlaces().filter(
      (p) => `${p.address}|${p.lat.toFixed(5)}|${p.lng.toFixed(5)}` !== key,
    ),
  ].slice(0, RECENT_MAX);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* abaikan */ }
  return next;
}

// ---- Submit order ----
// Niat idempotency terakhir di sesi halaman ini (pola idemRef
// QuickOrder): sidik jari sama -> kunci sama -> server
// mengembalikan order yang sama (Saldo tidak terpotong dua kali),
// termasuk sesudah dispatch gagal / respons hilang.
let lastIntent = null;

function makeUuid() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });
}

// Titik lokasi fleksibel dari paket lain: { label|address|name,
// lat, lon|lng } (AddressInput/TomTom memakai label+lat+lon,
// API memakai address+lat+lng).
function placeOf(place) {
  if (!place || typeof place !== "object") return null;
  const address = String(place.label ?? place.address ?? place.name ?? "").trim();
  const lat = Number(place.lat);
  const lng = Number(place.lng ?? place.lon);
  if (!address || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { address, lat, lng };
}

// Berat dari size fleksibel: angka kg, atau
// { weightKg | weight | kg, label | name, dimensions | dims }.
function sizeOf(size) {
  if (size == null) return { weightKg: null, label: "" };
  if (typeof size === "number" || typeof size === "string") {
    const kg = Number(size);
    return {
      weightKg: Number.isFinite(kg) && kg > 0 ? kg : null,
      label: typeof size === "string" && !Number.isFinite(kg) ? size.trim() : "",
    };
  }
  const kg = Number(size.weightKg ?? size.weight ?? size.kg);
  const dims = String(size.dimensions ?? size.dims ?? "").trim();
  const label = [String(size.label ?? size.name ?? "").trim(), dims]
    .filter(Boolean)
    .join(" · ");
  return { weightKg: Number.isFinite(kg) && kg > 0 ? kg : null, label };
}

// Cara bayar tampil/id -> nilai server (pola PAYMENT_VALUE
// QuickOrder; server hanya menerima "Tunai" | "QRIS" | "Saldo").
const PAYMENT_VALUE = {
  Tunai: "Tunai",
  tunai: "Tunai",
  cash: "Tunai",
  QRIS: "QRIS",
  qris: "QRIS",
  Saldo: "Saldo",
  saldo: "Saldo",
  "Saldo Bakulanku": "Saldo",
};

// submitDelivereOrder({ pickup, destination, stops, serviceId,
//   size, recipient, codeEnabled, paymentMethod, promoId, note,
//   distanceKm, durationMin })
// - pickup/destination/stops: { label|address, lat, lon|lng };
//   stops maks 5 (kelebihan dipotong, server menolak >5).
// - recipient: { name, phone, note } (boleh null).
// - distanceKm: jarak rute asli (TomTom) — WAJIB, server menolak
//   order tanpa distance_km dan mengecek kewajarannya terhadap
//   garis lurus. Boleh juga ditaruh di destination.distanceKm.
// Berhasil -> { order, dispatchError? }: order SUDAH tercipta di
// server; dispatchError terisi bila pencarian driver gagal —
// pemanggil menampilkan keadaan order itu, BUKAN form pesan ulang
// (pola createdOrder.dispatchFailed QuickOrder). Gagal membuat
// order -> throw Error dengan .code/.status/.data dari envelope
// server supaya pemanggil memetakan pesan ramah (401 = belum masuk).
export async function submitDelivereOrder({
  pickup,
  destination,
  stops = [],
  serviceId,
  size = null,
  recipient = null,
  codeEnabled = false,
  paymentMethod = "Tunai",
  promoId = null,
  note = "",
  distanceKm = null,
  durationMin = null,
} = {}) {
  const svc = findTdvService(serviceId);
  if (!svc) {
    const err = new Error("INVALID_SERVICE");
    err.code = "INVALID_SERVICE";
    throw err;
  }
  const from = placeOf(pickup);
  const to = placeOf(destination);
  if (!from || !to) {
    const err = new Error("INVALID_LOCATION");
    err.code = "INVALID_LOCATION";
    throw err;
  }
  const kmRaw = distanceKm ?? destination?.distanceKm ?? pickup?.distanceKm;
  const km = Math.round(Number(kmRaw) * 10) / 10;
  if (!Number.isFinite(km) || km <= 0) {
    const err = new Error("INVALID_DISTANCE");
    err.code = "INVALID_DISTANCE";
    throw err;
  }
  const payment = PAYMENT_VALUE[paymentMethod] ?? PAYMENT_VALUE[String(paymentMethod ?? "").trim()];
  if (!payment) {
    const err = new Error("INVALID_PAYMENT");
    err.code = "INVALID_PAYMENT";
    throw err;
  }

  const { weightKg, label: sizeLabel } = sizeOf(size);
  const recipientName = String(recipient?.name ?? "").trim();
  const recipientPhone = String(recipient?.phone ?? "").trim();
  const recipientPhoneDigits = recipientPhone.replace(/\D/g, "");
  // guest_name/guest_phone wajib berpasangan + HP min. 9 digit di
  // server; pasangan pincang tidak dikirim sebagai guest.
  const guestPair = Boolean(recipientName && recipientPhoneDigits.length >= 9);

  // Teks terbaca yang tidak punya field server (lihat batas di
  // kepala file): ditempel di akhir alamat tujuan.
  const extras = [];
  if (!guestPair && (recipientName || recipientPhone)) {
    extras.push(
      `Penerima: ${[recipientName, recipientPhone].filter(Boolean).join(" · ")}`,
    );
  }
  if (sizeLabel) extras.push(`Paket: ${sizeLabel}`);
  const noteText = String(note ?? "").trim();
  if (noteText) extras.push(`Catatan: ${noteText}`);
  const recipientNote = String(recipient?.note ?? "").trim();
  if (recipientNote) extras.push(`Catatan penerima: ${recipientNote}`);
  if (codeEnabled) {
    extras.push("Kode terima aktif — minta kode dari penerima sebelum serah terima");
  }
  const destinationAddress = extras.length
    ? `${to.address} | ${extras.join(" | ")}`
    : to.address;

  const cleanStops = (Array.isArray(stops) ? stops : [])
    .map(placeOf)
    .filter(Boolean)
    .slice(0, 5)
    .map((st) => ({ address: st.address, lat: st.lat, lng: st.lng }));

  const body = {
    service_type: svc.id,
    variant: svc.variant,
    pickup_address: from.address,
    pickup_lat: from.lat,
    pickup_lng: from.lng,
    destination_address: destinationAddress,
    destination_lat: to.lat,
    destination_lng: to.lng,
    stops: cleanStops,
    distance_km: km,
    duration_min:
      durationMin != null && Number.isFinite(Number(durationMin))
        ? Math.max(1, Math.round(Number(durationMin)))
        : null,
    payment_method: payment,
    guest_name: guestPair ? recipientName : null,
    guest_phone: guestPair ? recipientPhoneDigits : null,
    scheduled_at: null,
    package_weight_kg: weightKg,
    store_name: null,
    shopping_list: null,
    goods_estimate: null,
    food_order: null,
    promo_id: promoId ? String(promoId) : null,
  };

  // Sidik jari niat persis QuickOrder: isi material, jarak/durasi
  // di luar (hitung ulang rute yang bergetar bukan niat baru).
  const fingerprint = JSON.stringify({
    ...body,
    distance_km: undefined,
    duration_min: undefined,
  });
  const intent = idempotencyKeyForIntent(lastIntent, fingerprint, makeUuid);
  lastIntent = intent;
  body.idempotency_key = intent.key;

  const res = await apiFetch("/orders", { method: "POST", body });
  if (!res.ok || !res.data?.order?.id) {
    const err = new Error(res.error || "ORDER_FAILED");
    err.code = res.data?.code || res.data?.error || null;
    err.status = res.status;
    err.data = res.data ?? null;
    throw err;
  }
  const order = res.data.order;

  // Order biasa: cari driver (pola QuickOrder). Dispatch gagal
  // BUKAN kegagalan order — order + potongan Saldo sudah terjadi.
  const disp = await apiFetch("/dispatch", {
    method: "POST",
    body: { order_id: order.id },
  });
  if (!disp.ok) {
    return {
      order,
      dispatchError: {
        code: disp.data?.code || disp.data?.error || null,
        status: disp.status,
        error: disp.error || null,
        data: disp.data ?? null,
      },
    };
  }
  return { order };
}
