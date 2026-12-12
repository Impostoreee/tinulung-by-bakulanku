// Klien T-Bike/T-Car (Andrea 12 Des 2026 12:45 WIB) — layanan,
// quote tarif server, dan submit order sungguhan pola QuickOrder /
// tdelivere-client: POST /api/tinulung/orders lewat apiFetch,
// idempotency_key sidik jari isi material (jarak/durasi di luar
// sidik jari), lalu POST /api/tinulung/dispatch sesudah order
// tercipta (order terjadwal tidak di-dispatch sekarang — cron
// aktivasi yang menjalankannya, pola wizard).
//
// Tier HEMAT (Andrea 12 Des 2026 12:46 WIB): Hemat 10% lebih
// murah dari Cepat, dihitung SERVER sebagai layanan turunan
// motor_hemat/car_hemat (90% tarif perjalanan Cepat, jasa
// Rp2.000 penuh) — klien hanya menampilkan total fare-quote.
import { apiFetch } from "./tinulung-api";
import { fetchFareQuotes, quoteKey } from "./fare-quote-client";
import { idempotencyKeyForIntent } from "./tinulung-order-guard";
import { rupiah } from "./services-public";

export const formatRupiah = rupiah;

// Empat layanan penumpang. variant = nama varian resmi katalog
// publik (services-public.js) supaya resolveServiceKey server
// cocok. tab: "bike" | "car". tier "cepat" = baris CEPAT kartu
// terpilih; "second" = kartu kedua (Comfort / XL).
export const TBK_SERVICES = [
  { id: "motor", variant: "Ojek Motor", tab: "bike", tier: "cepat", maxDistanceKm: 300 },
  { id: "motor_hemat", variant: "Ojek Motor Hemat", tab: "bike", tier: "hemat", maxDistanceKm: 300 },
  { id: "bike_comfort", variant: "Motor Comfort", tab: "bike", tier: "second", maxDistanceKm: 300 },
  { id: "hemat", variant: "Mobil Hemat", tab: "car", tier: "cepat", maxDistanceKm: 300 },
  { id: "car_hemat", variant: "Mobil Hemat Tier", tab: "car", tier: "hemat", maxDistanceKm: 300 },
  { id: "xl", variant: "Mobil XL", tab: "car", tier: "second", maxDistanceKm: 300 },
];

export function findTbkService(serviceId) {
  return TBK_SERVICES.find((s) => s.id === serviceId) || null;
}

export function servicesForTab(tab) {
  return TBK_SERVICES.filter((s) => s.tab === tab);
}

// Quote 4 layanan untuk satu jarak lewat fare-quote-client
// (POST /api/tinulung/fare-quote; rumus tarif tidak ada di klien).
// fares[id] = tarif perjalanan (dasar voucher/poin, TANPA jasa);
// quotes[id] = total termasuk jasa Rp2.000 (sebelum voucher).
// Jasa TIDAK ditambahkan lagi di klien — jangan dobel.
export async function fetchTbkQuotes(distanceKm) {
  const km = Math.round(Number(distanceKm) * 10) / 10;
  const quotes = {};
  const fares = {};
  const reasons = {};
  if (!Number.isFinite(km) || km <= 0) {
    for (const svc of TBK_SERVICES) {
      quotes[svc.id] = null;
      fares[svc.id] = null;
      reasons[svc.id] = "invalid_distance";
    }
    return { quotes, fares, reasons };
  }
  const map = await fetchFareQuotes(
    TBK_SERVICES.map((svc) => ({ service: svc.id, km })),
  );
  for (const svc of TBK_SERVICES) {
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

// ---- Alamat terakhir lokal (perangkat ini saja) ----
// Pola tdelivere-client: alamat yang dipilih pengguna disimpan
// supaya daftar terakhir terisi walau belum ada riwayat order.
// Maks 8, tanpa duplikat, terbaru di depan.
const RECENT_KEY = "tinulung-tbike-recent-places";
const RECENT_MAX = 8;

export function loadTbkRecentPlaces() {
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

export function saveTbkRecentPlace(place) {
  const lat = Number(place?.lat);
  const lng = Number(place?.lng ?? place?.lon);
  const address = String(place?.address || place?.label || "").trim();
  if (!address || !Number.isFinite(lat) || !Number.isFinite(lng)) return loadTbkRecentPlaces();
  const key = `${address}|${lat.toFixed(5)}|${lng.toFixed(5)}`;
  const next = [
    { address, label: String(place?.label || address), lat, lng },
    ...loadTbkRecentPlaces().filter(
      (p) => `${p.address}|${p.lat.toFixed(5)}|${p.lng.toFixed(5)}` !== key,
    ),
  ].slice(0, RECENT_MAX);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* abaikan */ }
  return next;
}

// Metode bayar utama pilihan pengguna (swipe "Jadikan utama" di
// sheet pembayaran pratinjau) — preferensi perangkat ini saja.
const PRIMARY_PAY_KEY = "tinulung-tbike-primary-payment";
export function loadPrimaryPayment() {
  try {
    const v = localStorage.getItem(PRIMARY_PAY_KEY);
    return ["Saldo", "QRIS", "Tunai"].includes(v) ? v : "Saldo";
  } catch {
    return "Saldo";
  }
}
export function savePrimaryPayment(method) {
  try { localStorage.setItem(PRIMARY_PAY_KEY, method); } catch { /* abaikan */ }
}

// ---- Submit order ----
let lastIntent = null;

function makeUuid() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });
}

function placeOf(place) {
  if (!place || typeof place !== "object") return null;
  const address = String(place.label ?? place.address ?? place.name ?? "").trim();
  const lat = Number(place.lat);
  const lng = Number(place.lng ?? place.lon);
  if (!address || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { address, lat, lng };
}

// submitTbkOrder({ pickup, destination, stops, serviceId,
//   paymentMethod, promoId, scheduledAt, distanceKm, durationMin })
// scheduledAt: ISO string | null (maks 30 hari ditegakkan server;
// Saldo order terjadwal dipotong sekarang, pola wizard).
// Berhasil -> { order, dispatchError? }; order terjadwal tidak
// di-dispatch sekarang. Gagal membuat order -> throw Error dengan
// .code/.status/.data dari envelope server.
export async function submitTbkOrder({
  pickup,
  destination,
  stops = [],
  serviceId,
  paymentMethod = "Tunai",
  promoId = null,
  scheduledAt = null,
  distanceKm = null,
  durationMin = null,
} = {}) {
  const svc = findTbkService(serviceId);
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
  const km = Math.round(Number(distanceKm) * 10) / 10;
  if (!Number.isFinite(km) || km <= 0) {
    const err = new Error("INVALID_DISTANCE");
    err.code = "INVALID_DISTANCE";
    throw err;
  }
  if (!["Tunai", "QRIS", "Saldo"].includes(paymentMethod)) {
    const err = new Error("INVALID_PAYMENT");
    err.code = "INVALID_PAYMENT";
    throw err;
  }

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
    destination_address: to.address,
    destination_lat: to.lat,
    destination_lng: to.lng,
    stops: cleanStops,
    distance_km: km,
    duration_min:
      durationMin != null && Number.isFinite(Number(durationMin))
        ? Math.max(1, Math.round(Number(durationMin)))
        : null,
    payment_method: paymentMethod,
    guest_name: null,
    guest_phone: null,
    scheduled_at: scheduledAt || null,
    package_weight_kg: null,
    store_name: null,
    shopping_list: null,
    goods_estimate: null,
    food_order: null,
    promo_id: promoId ? String(promoId) : null,
  };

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

  // Order terjadwal: driver dicari cron aktivasi saat waktunya
  // tiba (pola wizard) — jangan dispatch sekarang.
  if (scheduledAt) return { order, scheduled: true };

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
