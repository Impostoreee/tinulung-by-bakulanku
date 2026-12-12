// Helper bersama route API Tinulung: format respons, paginasi, masking,
// haversine, serialisasi order, state log, ledger, dan logika batal order.
// Semua respons API: { ok: true, data } atau { ok: false, error, code }.

import { query, withTransaction, isDbNotConfigured } from "./tinulung-db.js";
import { serverErr } from "./i18n/server-errors.js";
import { getCommissionPercent, resolveServiceKey, APP_FEE, splitDriverShare, orderFullFare } from "./tinulung-fare.js";
import { splitFoodOrderMoney, orderMerchantMoney } from "./tinulung-merchant-money.js";
import { releaseMerchantPromoQuotaForOrder } from "./tinulung-merchant-promo.js";
import {
  driverWalletAccount,
  driverBonusAccount,
  driverPromoKey,
  driverPromoDecision,
  driverPromoStatus,
  commissionDueForOrder,
  planCashCommission,
  effectiveWalletBalance,
  cashCommissionKeys,
  driverTopupKeys,
  DRIVER_PROMO_AMOUNT,
} from "./tinulung-driver-balance.js";
import { gpsFreshness } from "./tinulung-driver-presence.js";

// ---------- respons ----------
export function ok(data, status = 200) {
  return Response.json({ ok: true, data }, { status });
}

export function fail(message, status = 400, code = null, extra = null) {
  const body = { ok: false, error: message };
  if (code) body.code = code;
  // Field tambahan terstruktur (mis. required/shortfall pada 402 saldo
  // driver) — hanya angka/kode aman, tidak pernah data pihak lain.
  if (extra && typeof extra === "object") Object.assign(body, extra);
  return Response.json(body, { status });
}

// Ubah error DB menjadi respons HTTP. DB belum dikonfigurasi -> 503,
// sisanya 500 tanpa membocorkan detail SQL ke klien. Pesan yang
// dikirim ke pengguna SELALU ramah — nama env var / tabel tidak pernah
// bocor ke layar (kode DB_NOT_CONFIGURED tetap ada untuk debugging
// di log server). lang: bahasa pesan (kamus srv.*, default "id") —
// diteruskan route pemanggil yang sudah membaca getServerLang()
// (helper ini sinkron dan tidak bisa membaca cookie sendiri).
export function dbErrorResponse(err, lang = "id") {
  if (err && err.code === "ACCOUNT_BLOCKED") {
    return fail(serverErr(lang, "srv.auth.account_blocked"), 403, "ACCOUNT_BLOCKED");
  }
  if (isDbNotConfigured(err)) {
    return fail(
      serverErr(lang, "srv.common.db_not_configured"),
      503,
      "DB_NOT_CONFIGURED",
    );
  }
  // DB penuh/sibuk (53300 slot habis, 57P03 starting up, 08006
  // koneksi putus): 503 jujur bisa dicoba lagi, bukan 500 mentah.
  if (err && ["53300", "57P03", "08006", "08001", "08004"].includes(String(err.code))) {
    console.error("[tinulung] db busy", err.code);
    return fail(serverErr(lang, "srv.common.db_busy"), 503, "DB_BUSY");
  }
  console.error("[tinulung]", err);
  return fail(serverErr(lang, "srv.common.internal"), 500, "INTERNAL");
}

export async function readJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
}

// ---------- paginasi ----------
export function pagination(searchParams) {
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20),
  );
  return { page, limit, offset: (page - 1) * limit };
}

export function pageMeta(page, limit, total) {
  return { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) };
}

// Paginasi offset/limit (antrean order merchant + katalog publik
// T-Food, perbaikan bug T-Merchant 12 Des 2026): hasil SELALU
// dibatasi limit dan respons membawa total + penanda terpotong,
// supaya klien tahu masih ada baris di luar jendela ini dan bisa
// memuat halaman berikutnya. Nilai rusak/negatif jatuh ke bawaan,
// limit dibatasi maxLimit — parameter klien tidak pernah bisa
// meminta hasil tanpa batas. `prefix` membaca "<prefix>_offset" /
// "<prefix>_limit" lebih dulu (per bagian antrean), lalu jatuh ke
// offset/limit umum.
export function offsetLimit(
  searchParams,
  { defaultLimit = 100, maxLimit = 100, prefix = null } = {},
) {
  const pick = (name) => {
    if (prefix) {
      const prefixed = searchParams.get(`${prefix}_${name}`);
      if (prefixed != null && prefixed !== "") return prefixed;
    }
    return searchParams.get(name);
  };
  const rawLimit = parseInt(pick("limit") || "", 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(maxLimit, Math.max(1, rawLimit))
    : Math.min(maxLimit, Math.max(1, defaultLimit));
  const rawOffset = parseInt(pick("offset") || "", 10);
  const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;
  return { offset, limit };
}

// Meta satu jendela offset/limit: total = seluruh baris yang cocok
// (bukan hanya yang terkirim), truncated/has_more = masih ada baris
// sesudah jendela ini, next_offset = offset halaman berikutnya
// (null bila sudah habis).
export function offsetPageMeta(offset, limit, total, returned) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const safeReturned = Math.max(0, Number(returned) || 0);
  const hasMore = offset + safeReturned < safeTotal;
  return {
    offset,
    limit,
    total: safeTotal,
    returned: safeReturned,
    truncated: hasMore,
    has_more: hasMore,
    next_offset: hasMore ? offset + safeReturned : null,
  };
}

// ---------- masking & geo ----------
// +6281234560987 -> +62812****0987 (dipakai di semua respons ke pihak lain).
export function maskPhone(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length < 8) return "****";
  return `+${digits.slice(0, 5)}****${digits.slice(-4)}`;
}

// Label perangkat dari User-Agent untuk riwayat masuk (halaman Keamanan
// Akun): OS + browser, mis. "Chrome di Android", "Safari di iPhone".
// Hanya OS/browser umum yang dikenali — model perangkat, lokasi, dan IP
// TIDAK dikarang (lokasi tidak tersimpan di tabel sesi). UA kosong /
// tidak dikenali -> "Perangkat tidak dikenal".
export function deviceLabelFromUserAgent(userAgent) {
  const ua = String(userAgent || "");
  if (!ua) return "Perangkat tidak dikenal";
  let os = null;
  if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/Macintosh|Mac OS X/i.test(ua)) os = "Mac";
  else if (/Linux/i.test(ua)) os = "Linux";
  let browser = null;
  if (/Edg\//i.test(ua) || /Edge\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";
  if (browser && os) return `${browser} di ${os}`;
  if (browser) return browser;
  if (os) return os;
  return "Perangkat tidak dikenal";
}

// Normalisasi nomor HP Indonesia ke E.164 (+62...). Mengembalikan null bila tidak valid.
// Menerima: "+62812…", "62812…", "0812…" (0 dibuang), dan "812…" (tanpa 0,
// diawali 8/9 — bentuk yang diharapkan di layar +62). Hasil akhir selalu +62….
export function normalizePhone(raw) {
  if (raw == null) return null;
  let d = String(raw).replace(/[\s\-().]/g, "");
  if (d.startsWith("+62")) d = d.slice(1);
  else if (d.startsWith("62")) d = d;
  else if (d.startsWith("0")) d = "62" + d.slice(1);
  else if (/^[89]/.test(d)) d = "62" + d;
  else return null;
  if (!/^62[8-9]\d{7,12}$/.test(d)) return null;
  return `+${d}`;
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function isValidLatLng(lat, lng) {
  return (
    Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  );
}

// ---------- serialisasi ----------
// fare_snapshot disimpan lengkap di DB (internal), tapi respons ke pelanggan
// HANYA berisi total + jarak — tanpa base_fare / per_km_rate. Admin boleh
// melihat snapshot lengkap (is_admin=true).

// ---------- dokumen driver ----------
// Jenis dokumen KYC (migrasi 001): 5 wajib + SKCK opsional.
export const DOC_TYPES = ["KTP", "SIM", "STNK", "FOTO_KENDARAAN", "FOTO_WAJAH", "SKCK"];
export const REQUIRED_DOC_TYPES = ["KTP", "SIM", "STNK", "FOTO_KENDARAAN", "FOTO_WAJAH"];
export const DOC_STATUSES = ["PENDING", "APPROVED", "REJECTED", "EXPIRED"];

// Turunkan status driver dari dokumen terbarunya (fungsi SQL migrasi
// 004). Mengembalikan status baru ('APPROVED'/'REJECTED'/'PENDING').
// SUSPENDED tidak disentuh fungsi itu. clientOrQueryFn = klien transaksi
// (dipakai route review/upload di dalam transaksi yang sama) atau query.
export async function refreshDriverStatus(clientOrQueryFn, driverId) {
  const q =
    typeof clientOrQueryFn === "function"
      ? clientOrQueryFn
      : (text, params) => clientOrQueryFn.query(text, params);
  const { rows } = await q(
    "SELECT tinulung_refresh_driver_status($1) AS status",
    [driverId],
  );
  return rows[0]?.status ?? null;
}

// Serialisasi satu baris tinulung_driver_documents.
// download_url: route /file (butuh sesi driver pemilik / admin) — hanya
// diisi bila file tersimpan di backend 'db'. file_url lama (tautan
// eksternal era sebelum storage) tetap dikirim apa adanya bila ada;
// klien JANGAN menampilkan file_url sebagai tautan publik tanpa
// memeriksa sesi — unduhan resmi lewat download_url.
export function serializeDriverDocument(row, { driverId = null } = {}) {
  if (!row) return null;
  const id = row.driver_id ?? driverId;
  const stored = row.storage_backend === "db";
  return {
    id: row.id,
    driver_id: id,
    doc_type: row.doc_type ?? null,
    status: row.status ?? null,
    file_name: row.file_name ?? null,
    mime_type: row.mime_type ?? null,
    file_size_bytes: row.file_size_bytes ?? null,
    storage_backend: row.storage_backend ?? null,
    // Tautan eksternal lama (bila ada). Bukan jalur unduhan utama.
    file_url: row.file_url ?? null,
    download_url:
      stored && id && row.id
        ? `/api/tinulung/drivers/${id}/documents/${row.id}/file`
        : null,
    rejection_reason: row.rejection_reason ?? null,
    reviewed_by: row.reviewed_by ?? null,
    reviewed_at: row.reviewed_at ?? null,
    expires_at: row.expires_at ?? null,
    expiry_grace_until: row.expiry_grace_until ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

// Serialisasi satu entri ledger untuk riwayat mutasi / pendapatan.
// amount bertanda: +credit (masuk) / -debit (keluar). TIDAK PERNAH
// menyertakan akun pihak lain atau bagi hasil — pemanggil memilih
// akun yang boleh dilihat pihak ini (CUSTOMER_WALLET milik sendiri /
// DRIVER_PAYABLE milik sendiri).
export function serializeLedgerEntry(row) {
  if (!row) return null;
  const credit = Number(row.credit) || 0;
  const debit = Number(row.debit) || 0;
  return {
    id: row.id,
    entry_type: row.entry_type ?? null,
    ref_type: row.ref_type ?? null,
    ref_id: row.ref_id ?? null,
    amount: credit - debit,
    currency: "IDR",
    description: row.description ?? null,
    created_at: row.created_at ?? null,
  };
}

export function publicFareSnapshot(snap) {
  if (!snap) return null;
  return {
    service_key: snap.service_key ?? null,
    variant: snap.variant ?? null,
    distance_km: snap.distance_km ?? null,
    // total = tarif SEBELUM diskon; total_fare di order (kolom) adalah
    // total SETELAH diskon. promo = info voucher yang dipakai order
    // ini (null bila tanpa voucher) — tampil ke pelanggan, tanpa info
    // bagi hasil driver.
    total: snap.total ?? snap.total_fare ?? null,
    promo: snap.promo ?? null,
    currency: "IDR",
  };
}

function parseSnapshot(row) {
  if (!row || row.fare_snapshot == null) return null;
  if (typeof row.fare_snapshot === "string") {
    try {
      return JSON.parse(row.fare_snapshot);
    } catch {
      return null;
    }
  }
  return row.fare_snapshot;
}

// ---------- foto bukti order layanan antar/belanja/makanan ----------
// Aturan Andrea 11 Des 2026: layanan T-Delivere, T-Shop, T-Mart, T-Food
// wajib foto PICKUP (pesanan diambil) sebelum mulai perjalanan dan foto
// DELIVERY (pesanan diterima penerima) sebelum order selesai. Layanan
// penumpang (T-Bike/T-Car) tidak wajib foto. Konstanta + helper tinggal
// di lib/services-public.js (modul murni) supaya komponen klien bisa memakainya
// tanpa menarik driver database ke bundle browser.
export const ORDER_PHOTO_TYPES = ["PICKUP", "DELIVERY"];
export { PHOTO_REQUIRED_SERVICE_TYPES, orderNeedsPhotos } from "./services-public.js";

// Satu foto bukti order -> bentuk API (URL file lewat route /file).
export function serializeOrderPhoto(row, orderId) {
  if (!row) return null;
  return {
    id: row.id,
    photo_type: row.photo_type,
    file_name: row.file_name ?? null,
    created_at: row.created_at ?? null,
    url: `/api/tinulung/orders/${orderId}/photos/${row.id}/file`,
  };
}

// Satu pesan chat -> bentuk API. Lampiran (migrasi 020) disertakan
// bila ada: image = gambar (tampil thumbnail), file = dokumen
// (tautan unduh); URL file lewat route /file yang memeriksa sesi.
export function serializeChatMessage(row, orderId) {
  if (!row) return null;
  const out = {
    id: row.id,
    order_id: row.order_id ?? orderId ?? null,
    sender_id: row.sender_id ?? null,
    sender_role: row.sender_role ?? null,
    message: row.message ?? "",
    is_read: Boolean(row.is_read),
    created_at: row.created_at ?? null,
    attachment: null,
  };
  if (row.attachment_type) {
    out.attachment = {
      type: row.attachment_type,
      name: row.attachment_name ?? null,
      mime: row.attachment_mime ?? null,
      size_bytes: row.attachment_size_bytes ?? null,
      url: `/api/tinulung/orders/${orderId}/chat/${row.id}/file`,
    };
  }
  return out;
}

// Biaya jasa aplikasi satu order (Rp) — dipakai settleOrderPayment
// dan cancelOrderInTx saat refund, supaya keduanya memakai angka yang
// sama persis: snapshot.app_fee bila ada, fallback APP_FEE bila total
// ada, dibatasi 0..total. (serializeOrder memakai rumus yang sama
// untuk tampilan; helper ini versi numerik untuk ledger.)
export function orderAppFee(order) {
  if (!order) return 0;
  const total = Number(order.total_fare) || 0;
  if (total <= 0) return 0;
  const snap = parseSnapshot(order);
  const fromSnap = snap?.app_fee != null ? Number(snap.app_fee) : null;
  const fee = fromSnap != null && Number.isFinite(fromSnap) ? fromSnap : APP_FEE;
  return Math.max(0, Math.min(fee, total));
}

// Total harga makanan satu order T-Food (Rp) dari
// fare_snapshot.food_order.total (ditulis orders route saat order
// dibuat: { merchant_id, merchant_nama, items, total }). Order
// non-food / snapshot tanpa food_order -> 0. Dipakai serializeOrder
// (ride_fare + food_total) dan awardOrderPoints (dasar poin tanpa
// harga makanan, ITEM 13) supaya keduanya memakai angka yang sama.
export function orderFoodTotal(order) {
  const snap = parseSnapshot(order);
  const total = snap?.food_order?.total != null ? Number(snap.food_order.total) : 0;
  return Number.isFinite(total) ? Math.max(0, total) : 0;
}

export function serializeOrder(row, { admin = false, driverLocation = null, photos = null, driverPhoto = false, driverMoney = false, cashCommission = null } = {}) {
  if (!row) return null;
  const snap = parseSnapshot(row);
  // Biaya jasa aplikasi + tarif perjalanan (rincian biaya pelanggan,
  // keputusan Andrea 11 Des 2026): order baru menyimpan app_fee di
  // snapshot; order lama tanpa app_fee memakai fallback APP_FEE bila
  // total_fare ada.
  const appFee = snap?.app_fee != null ? Number(snap.app_fee) : row.total_fare != null ? APP_FEE : null;
  // Total harga makanan T-Food (ITEM 13, 11 Des 2026): total_fare order
  // T-Food = tarif (setelah diskon) + biaya jasa + total makanan
  // (fare_snapshot.food_order.total, ditulis orders route). ride_fare
  // adalah tarif perjalanan SAJA — harga makanan dikeluarkan supaya
  // rincian biaya layar selesai-trip dan dasar poin tidak ikut
  // membengkak oleh harga makanan; total makanan dikirim terpisah di
  // food_total (0 untuk order non-food).
  const foodTotal = orderFoodTotal(row);
  const rideFare =
    appFee != null && row.total_fare != null
      ? Math.max(0, Number(row.total_fare) - appFee - foodTotal)
      : null;
  // Diskon voucher (rincian biaya layar selesai-trip, 11 Des 2026):
  // fare_snapshot.promo sudah menyimpan discount_amount +
  // total_before_discount sejak awal; rideFare di atas adalah tarif
  // SETELAH diskon, jadi baris diskon butuh angka sebelum diskon.
  const promo = snap?.promo ?? null;
  const discountAmount = promo?.discount_amount != null ? Math.max(0, Number(promo.discount_amount)) : 0;
  // Diskon promo warung (Batch F Fase 2): foodTotal di atas adalah
  // total makanan DIBAYAR sesudah diskon warung; rincian pelanggan
  // menampilkan total sebelum diskon + baris "Diskon warung -RpX".
  // Kolom snapshot 040 didahulukan, fare_snapshot jadi cadangan.
  const merchantPromoSnap = snap?.food_order?.merchant_promo ?? null;
  const merchantDiscountAmount =
    row.merchant_discount_amount != null
      ? Math.max(0, Number(row.merchant_discount_amount) || 0)
      : merchantPromoSnap?.discount_amount != null
        ? Math.max(0, Number(merchantPromoSnap.discount_amount) || 0)
        : 0;
  const foodTotalBeforeDiscount =
    row.merchant_food_total_before_discount != null
      ? Math.max(0, Number(row.merchant_food_total_before_discount) || 0)
      : snap?.food_order?.total_before_discount != null
        ? Math.max(0, Number(snap.food_order.total_before_discount) || 0)
        : foodTotal + merchantDiscountAmount;
  const fareBeforeDiscount =
    promo?.total_before_discount != null ? Math.max(0, Number(promo.total_before_discount)) : null;
  return {
    id: row.id,
    customer_id: row.customer_id ?? null,
    customer_name: row.customer_name ?? null,
    // Nomor HP pelanggan selalu termasker di respons API.
    customer_phone: maskPhone(row.customer_phone),
    service_type: row.service_type ?? null,
    variant: row.variant ?? null,
    pickup_address: row.pickup_address ?? null,
    pickup_lat: row.pickup_lat ?? null,
    pickup_lng: row.pickup_lng ?? null,
    destination_address: row.destination_address ?? null,
    destination_lat: row.destination_lat ?? null,
    destination_lng: row.destination_lng ?? null,
    distance_km: row.distance_km ?? null,
    duration_min: row.duration_min ?? null,
    // Pemberhentian / multi-stop (maks 5, kolom jsonb) — dipakai
    // "Pesan lagi" supaya stop lama ikut terisi di wizard. Bentuk tiap
    // stop: { address, lat, lng } (seperti yang disimpan orders route).
    stops: (() => {
      if (row.stops == null) return null;
      if (Array.isArray(row.stops)) return row.stops;
      if (typeof row.stops === "string") {
        try {
          const parsed = JSON.parse(row.stops);
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
      return null;
    })(),
    // Detail belanja/paket (T-Mart/T-Shop/T-Delivere Hemat): nama toko,
    // daftar belanja, perkiraan harga barang, berat paket.
    store_name: row.store_name ?? null,
    shopping_list: row.shopping_list ?? null,
    goods_estimate: row.goods_estimate ?? null,
    // Harga barang sebenarnya (ITEM 6, 11 Des 2026): diisi driver saat
    // belanja, disimpan di fare_snapshot.goods_actual — tanpa kolom
    // baru. null bila driver belum mengisi / bukan order belanja.
    goods_actual: snap?.goods_actual != null ? Number(snap.goods_actual) : null,
    package_weight_kg: row.package_weight_kg != null ? Number(row.package_weight_kg) : null,
    // Order untuk orang lain (guest): nama penumpang tampil apa adanya —
    // driver yang ditugaskan ke order ini perlu melihat nama guest (bukan
    // nama pemilik akun) saat menjemput. Nomor HP guest termasker seperti
    // customer_phone (pola yang sama: nomor lengkap tidak pernah keluar
    // lewat serializeOrder; bila Andrea memutuskan driver boleh melihat
    // nomor guest lengkap, itu perubahan terpisah).
    guest_name: row.guest_name ?? null,
    guest_phone: maskPhone(row.guest_phone),
    // Waktu penjemputan yang diinginkan (order terjadwal); null = langsung.
    scheduled_at: row.scheduled_at ?? null,
    fare: admin ? snap : publicFareSnapshot(snap),
    total_fare: row.total_fare ?? null,
    // Biaya jasa aplikasi + tarif perjalanan — angka yang memang
    // ditampilkan ke pelanggan di rincian biaya (layar selesai-trip).
    app_fee: appFee,
    ride_fare: rideFare,
    // Total harga makanan T-Food (0 bila bukan order makanan) — baris
    // tersendiri di rincian biaya; BUKAN bagian ride_fare dan bukan
    // dasar poin (ITEM 13, 11 Des 2026).
    food_total: foodTotal,
    // Promo warung (Batch F Fase 2): total makanan sebelum diskon
    // warung + diskonnya (0 bila tanpa promo). food_total tetap
    // sesudah diskon, jadi sebelum - diskon = food_total.
    food_total_before_discount: foodTotalBeforeDiscount,
    merchant_discount_amount: merchantDiscountAmount,
    // Diskon voucher (0 bila tanpa voucher) + tarif sebelum diskon —
    // dipakai baris "Diskon voucher" di rincian selesai-trip.
    discount_amount: discountAmount,
    fare_before_discount: fareBeforeDiscount,
    payment_method: row.payment_method ?? null,
    status: row.status ?? null,
    // Tahap merchant T-Food (Batch C, migrasi 036): pelanggan/driver/
    // admin melihat warung sedang di tahap apa (menunggu diterima,
    // dimasak, siap, ditolak + alasannya). NULL untuk order non-food.
    // Tanpa komisi/ongkir tambahan — food_order ringkas publik di
    // bawah hanya nama warung + item + total makanan + catatan.
    merchant_id: row.merchant_id ?? null,
    merchant_status: row.merchant_status ?? null,
    merchant_prep_minutes:
      row.merchant_prep_minutes != null ? Number(row.merchant_prep_minutes) : null,
    merchant_respond_deadline: row.merchant_respond_deadline ?? null,
    merchant_reject_reason: row.merchant_reject_reason ?? null,
    merchant_accepted_at: row.merchant_accepted_at ?? null,
    merchant_ready_at: row.merchant_ready_at ?? null,
    // Talangan bersih Tunai untuk driver yang ditugaskan/admin saja
    // (Batch D): driver perlu tahu persis yang dibayar ke warung.
    // Pelanggan TIDAK pernah menerima field ini (driverMoney hanya
    // diset pemanggil untuk sesi driver/admin).
    // Sumber potongan Tunai (saldo driver, 11 Des 2026): hanya bila
    // pemanggil memuatnya untuk driver yang ditugaskan/admin —
    // pelanggan TIDAK PERNAH menerima info saldo/potongan driver.
    ...(cashCommission && (driverMoney || admin)
      ? { cash_commission: cashCommission }
      : {}),
    ...(driverMoney || admin
      ? {
          merchant_net_amount:
            row.merchant_net_amount != null
              ? Number(row.merchant_net_amount)
              : snap?.food_order?.net_amount != null
                ? Number(snap.food_order.net_amount)
                : null,
        }
      : {}),
    // food_order publik: HANYA nama warung + item + total + catatan.
    // Snapshot uang merchant Batch D di fare_snapshot.food_order
    // (commission_percent/commission_amount/net_amount) dan kolom
    // orders merchant_* TIDAK PERNAH ikut ke sini — komisi/bersih
    // merchant bukan urusan pelanggan (juga fare publik di atas hanya
    // publicFareSnapshot; snapshot penuh hanya untuk admin).
    food_order: snap?.food_order
      ? {
          merchant_nama: snap.food_order.merchant_nama ?? null,
          items: Array.isArray(snap.food_order.items)
            ? snap.food_order.items.map((it) => ({
                menu_id: it?.menu_id ?? null,
                nama: it?.nama ?? null,
                kategori: it?.kategori ?? null,
                harga: it?.harga != null ? Number(it.harga) : null,
                qty: it?.qty != null ? Number(it.qty) : null,
                subtotal: it?.subtotal != null ? Number(it.subtotal) : null,
              }))
            : [],
          total: snap.food_order.total != null ? Number(snap.food_order.total) : null,
          // Promo warung yang dipakai (yang memang dilihat pelanggan
          // di wizard): nama + persen + diskon. Tanpa komisi/bersih.
          total_before_discount: foodTotalBeforeDiscount,
          merchant_promo: merchantPromoSnap
            ? {
                id: merchantPromoSnap.id ?? null,
                nama: merchantPromoSnap.nama ?? null,
                persen_diskon:
                  merchantPromoSnap.persen_diskon != null
                    ? Number(merchantPromoSnap.persen_diskon)
                    : null,
                discount_amount: merchantDiscountAmount,
              }
            : null,
          note: snap.food_order.note ?? null,
        }
      : null,
    driver_id: row.driver_id ?? null,
    // Identitas driver untuk penumpang (identifikasi di titik jemput):
    // nama + jenis/merk kendaraan + plat + rating. Bukan info pendapatan
    // / pembagian hasil. Rating tampil apa adanya (null = belum ada ulasan).
    driver_name: row.driver_name ?? null,
    driver_vehicle_type: row.driver_vehicle_type ?? null,
    driver_vehicle_brand: row.driver_vehicle_brand ?? null,
    driver_vehicle_plate: row.driver_vehicle_plate ?? null,
    driver_rating_avg: row.driver_rating_avg != null ? Number(row.driver_rating_avg) : null,
    driver_rating_count: row.driver_rating_count != null ? Number(row.driver_rating_count) : null,
    // Foto wajah driver (dokumen FOTO_WAJAH yang sudah APPROVED, terbaru)
    // — dipakai admin di halaman order live sebagai foto profil, dan
    // pelanggan di kartu driver (identifikasi di titik jemput). URL file
    // dokumen hanya bisa dibuka sesi admin / pemilik dokumen / pelanggan
    // pemilik order yang ditugaskan ke driver itu (route /file memeriksa
    // itu), jadi pelanggan lain tidak bisa membukanya walau URL-nya bocor.
    // null bila belum ada foto wajah yang disetujui. Opsi driverPhoto
    // diisi pemanggil (detail order + riwayat) bila pihak ini boleh
    // melihat foto driver; admin selalu boleh.
    driver_photo_url:
      (admin || driverPhoto) && row.driver_id && row.driver_photo_document_id
        ? `/api/tinulung/drivers/${row.driver_id}/documents/${row.driver_photo_document_id}/file`
        : null,
    // Posisi driver terakhir (diisi pemanggil via opsi driverLocation;
    // null bila belum ada / tidak boleh dilihat pihak ini). Hanya lat/lng
    // + kesegaran — tanpa info pendapatan / pembagian hasil.
    driver_location: driverLocation,
    // Foto bukti (diisi pemanggil via opsi photos; null bila pemanggil
    // tidak memuatnya — mis. daftar order). Tiap foto: id, jenis, nama
    // file, waktu unggah, URL file (route /file memeriksa sesi).
    order_photos: photos ?? null,
    cancelled_at: row.cancelled_at ?? null,
    // Alasan batal sistem (mis. 'NO_DRIVER' dari sweep pencarian,
    // 'FAKE_ORDER'); null untuk batal biasa / order belum batal.
    // Pelanggan perlu tahu ordernya batal karena tidak ada driver,
    // bukan sekadar melihat status CANCELLED.
    cancel_reason: row.cancel_reason ?? null,
    version: row.version ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

export function serializeDriver(row, { selfOrAdmin = false } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    // Kode ID tampil TL-xxxx (migrasi 049); null sebelum migrasi.
    driver_code: row.driver_code ?? null,
    name: row.name ?? null,
    phone: selfOrAdmin ? (row.phone ?? null) : maskPhone(row.phone),
    email: row.email ?? null,
    vehicle_type: row.vehicle_type ?? null,
    vehicle_brand: row.vehicle_brand ?? null,
    vehicle_plate: row.vehicle_plate ?? null,
    // Kategori kendaraan: 'standard' atau 'comfort' (motor besar).
    // T-Bike Comfort hanya didispatch ke driver MOTOR + comfort.
    vehicle_category: row.vehicle_category ?? "standard",
    status: row.status ?? null,
    // Alasan admin REJECTED/SUSPENDED (migrasi 051) — HANYA untuk
    // driver pemilik/admin dan hanya selama statusnya memang
    // REJECTED/SUSPENDED (alasan basi sesudah APPROVED lagi tidak
    // tampil); pihak lain (pelanggan) tidak pernah melihatnya.
    status_reason:
      selfOrAdmin && (row.status === "REJECTED" || row.status === "SUSPENDED")
        ? (row.status_reason ?? null)
        : null,
    is_online: row.is_online ?? false,
    rating_avg: row.rating_avg != null ? Number(row.rating_avg) : null,
    rating_count: row.rating_count ?? 0,
    last_location_at: row.last_location_at ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

// ---------- akses order & lokasi driver (realtime) ----------
// Status saat chat / SOS / tracking aktif.
export const CHAT_ACTIVE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

// Pihak order: admin semua; pelanggan hanya order miliknya; driver hanya
// order yang ditugaskan padanya. Dipakai route realtime/auth, /events,
// dan chat. user = baris sesi (getSessionUser); order = baris orders.
export function authorizeOrderParty(user, order) {
  if (!user || !order) return { allowed: false, role: null };
  if (user.role === "ADMIN") return { allowed: true, role: "ADMIN" };
  if (user.role === "CUSTOMER" && order.customer_id === user.id) {
    return { allowed: true, role: "CUSTOMER" };
  }
  if (user.role === "DRIVER" && user.driver_id && order.driver_id === user.driver_id) {
    return { allowed: true, role: "DRIVER" };
  }
  return { allowed: false, role: null };
}

// Kesegaran GPS (acuan Kawai bagian J + dispatch): FRESH < 45 detik
// (selaras heartbeat ONLINE 10 detik — klaster C poin 4), STALE < 5
// menit, EXPIRED >= 5 menit. Angka hidup di tinulung-driver-presence.js
// supaya server dan klien tidak berbeda. Dihitung dari
// last_location_at — TIDAK disimpan sebagai kolom (nilai tersimpan
// akan basi); yang disimpan di DB hanya posisi + stempel waktunya
// (tinulung_drivers last_lat/last_lng/last_location_at).
export function gpsFreshnessOf(lastLocationAt) {
  return gpsFreshness(lastLocationAt);
}

// Payload driver_location untuk respons ke pelanggan/driver/admin:
// { lat, lng, bearing, updated_at, freshness, gps_age_seconds } atau null
// bila driver belum pernah mengirim lokasi. Terima baris driver (last_lat /
// last_lng / last_location_at / last_bearing) atau bentuk { lat, lng, bearing, updated_at }.
// bearing = sudut arah 0–359,9 derajat (0 = utara), null bila belum ada.
export function driverLocationPayload(driverRow) {
  if (!driverRow) return null;
  const lat = Number(driverRow.last_lat ?? driverRow.lat);
  const lng = Number(driverRow.last_lng ?? driverRow.lng ?? driverRow.lon);
  const updatedAt = driverRow.last_location_at ?? driverRow.updated_at ?? null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const bearingRaw = Number(driverRow.last_bearing ?? driverRow.bearing);
  const bearing = Number.isFinite(bearingRaw) && bearingRaw >= 0 && bearingRaw < 360
    ? Math.round(bearingRaw * 10) / 10
    : null;
  return { lat, lng, bearing, updated_at: updatedAt, ...gpsFreshnessOf(updatedAt) };
}

// ---------- state machine order ----------
export const ORDER_TRANSITIONS = {
  // SCHEDULED: hanya ke SEARCHING (aktivasi saat waktunya tiba) atau
  // CANCELLED (batal sebelum aktif) — sama dengan trigger DB (012).
  SCHEDULED: ["SEARCHING", "CANCELLED"],
  SEARCHING: ["ASSIGNED", "CANCELLED"],
  // ASSIGNED/ARRIVED -> SEARCHING: driver membatalkan sebelum IN_TRIP,
  // order dicarikan driver lain (driver_id dikosongkan; migrasi 046).
  ASSIGNED: ["ARRIVED", "SEARCHING", "CANCELLED"],
  ARRIVED: ["IN_TRIP", "SEARCHING", "CANCELLED"],
  // IN_TRIP -> CANCELLED HANYA jalur fake-order (cancel_reason
  // 'FAKE_ORDER'; migrasi 046) — pembatalan biasa tetap ditolak.
  IN_TRIP: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

// SCHEDULED ikut "live" di daftar admin (belum jalan tapi menunggu
// aktivasi) — order terjadwal harus terlihat admin sebelum waktunya tiba.
export const ACTIVE_ORDER_STATUSES = ["SCHEDULED", "SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"];

export async function writeStateLog(clientOrQueryFn, { order_id, from_status, to_status, actor_id, actor_role, note = null }) {
  const q =
    typeof clientOrQueryFn === "function"
      ? clientOrQueryFn
      : (text, params) => clientOrQueryFn.query(text, params);
  await q(
    `INSERT INTO tinulung_order_state_logs
       (order_id, from_status, to_status, changed_by, changed_by_role, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [order_id, from_status, to_status, actor_id ?? null, actor_role ?? null, note],
  );
}

// ---------- ledger ----------
// Akun ledger: CUSTOMER_WALLET:<customer_id>, DRIVER_PAYABLE:<driver_id>,
// MERCHANT_PAYABLE:<merchant_id> (hak bersih merchant T-Food, Batch D),
// PLATFORM, PLATFORM_HOLD (uang pelanggan Saldo yang ditahan sejak pesan
// sampai trip selesai).
// Idempotency: idempotency_key unik; ON CONFLICT DO NOTHING = replay aman.
// entry_type: jenis entri (PAYMENT/REFUND/TOPUP/...). WAJIB diisi —
// kolomnya NOT NULL tanpa default di migrasi 001 (dan migrasi 004
// memberi DEFAULT 'PAYMENT' sebagai jaring pengaman). Default di sini
// = ref_type pemanggil supaya pemanggil lama tetap jalan.
export async function insertLedger(client, { account, entry_type = null, ref_type, ref_id, debit = 0, credit = 0, idempotency_key, description = null }) {
  const { rows } = await client.query(
    `INSERT INTO tinulung_ledger_entries
       (account, entry_type, ref_type, ref_id, debit, credit, idempotency_key, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING *`,
    [account, entry_type ?? ref_type ?? "PAYMENT", ref_type, ref_id ?? null, debit, credit, idempotency_key, description],
  );
  return rows[0] ?? null; // null = sudah pernah dicatat (replay idempotency key)
}

export async function ledgerBalance(clientOrQueryFn, account) {
  const q =
    typeof clientOrQueryFn === "function"
      ? clientOrQueryFn
      : (text, params) => clientOrQueryFn.query(text, params);
  const { rows } = await q(
    "SELECT COALESCE(SUM(credit - debit), 0)::bigint AS balance FROM tinulung_ledger_entries WHERE account = $1",
    [account],
  );
  return Number(rows[0]?.balance ?? 0);
}

// ---------- saldo driver dua kantong (Andrea 11 Des 2026) ----------
// Dompet = DRIVER_PAYABLE:<id> (top up + penghasilan, bisa ditarik),
// bonus = DRIVER_BONUS:<id> (promo, tidak bisa ditarik, hanya
// potongan). Logika murninya di tinulung-driver-balance.js; di sini
// hanya baca/tulis ledger-nya. Ledger generik — tanpa migrasi.
// Reserve payout driver: total permintaan tarik REQUESTED yang
// menahan saldo efektif dompet (klaster D). Tabel payout belum ada
// (migrasi 027 belum diterapkan di lingkungan itu) = belum ada
// permintaan yang mungkin tercatat, reserve 0 — dicek lewat
// to_regclass supaya transaksi pemanggil tidak rusak oleh error
// tabel-hilang; jalur payout sendiri tetap gagal apa adanya.
export async function driverPayoutReserve(clientOrQueryFn, driverId) {
  const q =
    typeof clientOrQueryFn === "function"
      ? clientOrQueryFn
      : (text, params) => clientOrQueryFn.query(text, params);
  const reg = await q(
    "SELECT to_regclass('public.tinulung_driver_payouts') AS tbl",
  );
  if (!reg.rows[0]?.tbl) return { reserve: 0, activeCount: 0 };
  const { rows } = await q(
    `SELECT COALESCE(SUM(amount), 0)::bigint AS reserve,
            COUNT(*)::int AS active_count
       FROM tinulung_driver_payouts
      WHERE driver_id = $1 AND status = 'REQUESTED'`,
    [driverId],
  );
  return {
    reserve: Math.max(0, Number(rows[0]?.reserve ?? 0)),
    activeCount: Number(rows[0]?.active_count ?? 0),
  };
}

export async function driverBalanceSnapshot(clientOrQueryFn, driverId) {
  const wallet = await ledgerBalance(clientOrQueryFn, driverWalletAccount(driverId));
  const bonus = await ledgerBalance(clientOrQueryFn, driverBonusAccount(driverId));
  const { reserve, activeCount } = await driverPayoutReserve(clientOrQueryFn, driverId);
  const effectiveWallet = effectiveWalletBalance({ wallet, payoutReserve: reserve });
  return {
    wallet,
    bonus,
    payout_reserve: reserve,
    active_payout_count: activeCount,
    effective_wallet: effectiveWallet,
    withdrawable: effectiveWallet,
  };
}

// Reserve potongan trip Tunai aktif (audit kritis 14): kewajiban
// potongan order ASSIGNED/ARRIVED/IN_TRIP mengurangi saldo yang
// boleh ditarik/dikoreksi admin, supaya driver tidak menarik semua
// lalu Saldo minus saat trip selesai.
export async function driverActiveTripReserve(client, driverId) {
  const q = typeof client === "function" ? client : (t,p)=>client.query(t,p);
  const { rows } = await q(
    `SELECT * FROM tinulung_orders
      WHERE driver_id = $1 AND payment_method = 'Tunai'
        AND status IN ('ASSIGNED','ARRIVED','IN_TRIP')`,
    [driverId],
  );
  let reserve = 0;
  for (const order of rows) {
    const pct = await getCommissionPercent(
      resolveServiceKey(order.service_type, order.variant),
      typeof client === "function" ? null : client,
    );
    const due = commissionDueForOrder(order, { commissionPct: pct, appFee: orderAppFee(order) });
    reserve += Math.max(0, due.amount);
  }
  return reserve;
}

// Kunci advisory per driver di dalam transaksi: gerbang accept,
// potongan Tunai, top up, dan payout PAID tidak balapan mengubah
// saldo yang sama. Dilepas otomatis saat transaksi berakhir.
export async function lockDriverBalance(client, driverId) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `tinulung:driver-balance:${driverId}`,
  ]);
}

// Kunci advisory per pelanggan untuk SEMUA debit Saldo pelanggan
// (temuan audit 6): saldo CUSTOMER_WALLET adalah SUM ledger tanpa
// baris saldo yang bisa di-FOR UPDATE, jadi cek-saldo-lalu-debit
// tanpa kunci balapan — dua debit bersamaan (order + tip, order +
// admin tandai penarikan PAID, dst.) sama-sama membaca saldo lama,
// sama-sama lolos, dan saldo akhir minus. Satu kunci yang sama di
// semua jalur debit (chargeOrderAtBooking, tip ratings,
// gateway-tips PAY_BALANCE, admin customer-payout PAID, top up
// dompet driver dari Saldo) menyerialkan cek + debit dalam
// transaksi pemanggil; dilepas otomatis saat transaksi berakhir.
// Kunci ini kunci TERAKHIR yang diambil jalur-jalur itu (sesudah
// kunci baris order/payout/rating) dan pemegangnya tidak mengambil
// kunci baris lain sesudahnya, jadi tidak ada siklus deadlock.
// Kredit (refund/top-up gateway/tukar poin) tidak perlu kunci ini:
// kredit tidak pernah membuat saldo minus.
export function customerWalletLockKey(customerId) {
  return `tinulung:customer-wallet:${customerId}`;
}

export async function lockCustomerWallet(client, customerId) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    customerWalletLockKey(customerId),
  ]);
}

async function promoRecipientCount(clientOrQueryFn) {
  const q =
    typeof clientOrQueryFn === "function"
      ? clientOrQueryFn
      : (text, params) => clientOrQueryFn.query(text, params);
  const { rows } = await q(
    `SELECT COUNT(*)::int AS total FROM tinulung_ledger_entries
      WHERE idempotency_key LIKE $1 AND credit > 0`,
    ["promo-first50:%"],
  );
  return Number(rows[0]?.total ?? 0);
}

// Status promo publik (tanpa data pribadi): sisa kuota 50 pertama.
export async function getDriverPromoStatus(clientOrQueryFn) {
  return driverPromoStatus(await promoRecipientCount(clientOrQueryFn));
}

// Kredit bonus Rp25.000 saat admin menyetujui driver, hanya untuk 50
// penerima pertama. Idempoten (promo-first50:<driver_id>) dan aman
// balapan: kunci advisory promo + hitung penerima + insert dalam
// transaksi pemanggil yang sama. Driver yang sudah menerima tidak
// pernah dikredit dua kali dan tidak memakan kuota baru.
export async function grantDriverPromoIfEligible(client, driverId) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    "tinulung:promo-first50",
  ]);
  const existing = await client.query(
    "SELECT credit FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
    [driverPromoKey(driverId)],
  );
  const count = await promoRecipientCount(client);
  const decision = driverPromoDecision({
    alreadyReceived: existing.rows.length > 0,
    recipientCount: count,
  });
  if (!decision.grant) return { ...decision, granted: false };
  const entry = await insertLedger(client, {
    account: driverBonusAccount(driverId),
    ref_type: "PROMO",
    ref_id: driverId,
    credit: DRIVER_PROMO_AMOUNT,
    idempotency_key: driverPromoKey(driverId),
    description: "Saldo bonus promo 50 driver pertama",
  });
  return {
    ...decision,
    granted: Boolean(entry),
    recipient_count: count + (entry ? 1 : 0),
    remaining: Math.max(0, decision.remaining - (entry ? 1 : 0)),
  };
}

// Top up dompet driver dari Saldo (CUSTOMER_WALLET) akun user yang
// sama: debit dompet pelanggan + kredit DRIVER_PAYABLE, atomik dalam
// transaksi pemanggil, idempoten per kunci klien. Replay kunci sama +
// jumlah sama = hasil lama tanpa debit baru; kunci sama + jumlah
// beda = IDEMPOTENCY_CONFLICT. Saldo pelanggan kurang ->
// INSUFFICIENT_BALANCE (dengan required/balance/shortfall).
export async function transferCustomerWalletToDriverWallet(
  client,
  { userId, driverId, amount, key },
) {
  await lockDriverBalance(client, driverId);
  await lockCustomerWallet(client, userId);
  const keys = driverTopupKeys(driverId, key);
  // Kedua entri pasangan top up diperiksa (bukan hanya kredit
  // dompet): replay hanya sah bila debit Saldo akun DAN kredit
  // dompet sama-sama tercatat dengan jumlah persis sama. Satu entri
  // yatim / jumlah beda = konflik — jangan pernah mengkredit tanpa
  // debit pasangannya, dan jangan mendebit ulang.
  const existing = await client.query(
    `SELECT account, debit, credit, idempotency_key
       FROM tinulung_ledger_entries
      WHERE idempotency_key IN ($1, $2)`,
    [keys.customer, keys.wallet],
  );
  if (existing.rows.length > 0) {
    const customerEntry = existing.rows.find((r) => r.idempotency_key === keys.customer);
    const walletEntry = existing.rows.find((r) => r.idempotency_key === keys.wallet);
    const pairMatches =
      customerEntry &&
      walletEntry &&
      customerEntry.account === `CUSTOMER_WALLET:${userId}` &&
      Number(customerEntry.debit) === amount &&
      Number(customerEntry.credit) === 0 &&
      walletEntry.account === driverWalletAccount(driverId) &&
      Number(walletEntry.credit) === amount &&
      Number(walletEntry.debit) === 0;
    if (!pairMatches) {
      const err = new Error("IDEMPOTENCY_CONFLICT");
      err.code = "IDEMPOTENCY_CONFLICT";
      throw err;
    }
    const snap = await driverBalanceSnapshot(client, driverId);
    return {
      replayed: true,
      amount,
      ...snap,
      customer_wallet_balance: await ledgerBalance(client, `CUSTOMER_WALLET:${userId}`),
    };
  }
  const customerBalance = await ledgerBalance(client, `CUSTOMER_WALLET:${userId}`);
  if (customerBalance < amount) {
    const err = new Error("INSUFFICIENT_BALANCE");
    err.code = "INSUFFICIENT_BALANCE";
    err.required = amount;
    err.balance = customerBalance;
    err.shortfall = amount - customerBalance;
    throw err;
  }
  const debitEntry = await insertLedger(client, {
    account: `CUSTOMER_WALLET:${userId}`,
    ref_type: "TOPUP",
    ref_id: driverId,
    debit: amount,
    idempotency_key: keys.customer,
    description: "Top up dompet driver dari Saldo",
  });
  const creditEntry = await insertLedger(client, {
    account: driverWalletAccount(driverId),
    ref_type: "TOPUP",
    ref_id: driverId,
    credit: amount,
    idempotency_key: keys.wallet,
    description: "Top up dompet driver dari Saldo",
  });
  // insertLedger null = kunci sudah ada (ON CONFLICT DO NOTHING).
  // Di bawah kunci advisory per driver ini tidak boleh terjadi
  // sesudah cek pasangan di atas; bila tetap terjadi, batalkan
  // transaksi (throw) supaya tidak ada kredit tanpa debit.
  if (!debitEntry || !creditEntry) {
    const err = new Error("IDEMPOTENCY_CONFLICT");
    err.code = "IDEMPOTENCY_CONFLICT";
    throw err;
  }
  const snap = await driverBalanceSnapshot(client, driverId);
  return {
    replayed: false,
    amount,
    ...snap,
    customer_wallet_balance: customerBalance - amount,
  };
}

// Baca sumber potongan Tunai yang sudah tercatat untuk satu order
// (respons complete / detail order driver-admin). null = belum ada
// potongan tercatat (bukan Tunai / belum selesai / potongan 0).
export async function readCashCommission(clientOrQueryFn, orderId) {
  const q =
    typeof clientOrQueryFn === "function"
      ? clientOrQueryFn
      : (text, params) => clientOrQueryFn.query(text, params);
  const keys = cashCommissionKeys(orderId);
  const { rows } = await q(
    `SELECT account, debit, credit, idempotency_key
       FROM tinulung_ledger_entries
      WHERE idempotency_key IN ($1, $2, $3)`,
    [keys.bonus, keys.wallet, keys.platform],
  );
  if (rows.length === 0) return null;
  let fromBonus = 0;
  let fromWallet = 0;
  for (const row of rows) {
    if (row.idempotency_key === keys.bonus) fromBonus = Number(row.debit) - Number(row.credit);
    if (row.idempotency_key === keys.wallet) fromWallet = Number(row.debit) - Number(row.credit);
  }
  return { amount: fromBonus + fromWallet, from_bonus: fromBonus, from_wallet: fromWallet };
}

// ---------- bayar di awal (Andrea 11 Des 2026) ----------
// Order Saldo dipotong saat dibuat (bukan setelah trip selesai).
//   - debit  CUSTOMER_WALLET:<customer_id> sebesar total_fare
//     (idempotency pay:<order_id>)
//   - credit PLATFORM_HOLD sebesar total_fare — uang pelanggan yang
//     ditahan sampai trip selesai (idempotency pay:<order_id>:hold).
// Harga barang T-Mart/T-Shop (ITEM 6, 11 Des 2026): bila goodsEstimate
// > 0 (order Saldo + perkiraan diisi), perkiraan itu DITAHAN juga
// dengan pola yang sama — entri terpisah supaya settle/refund bisa
// membedakan ongkir vs barang:
//   - debit  CUSTOMER_WALLET:<customer_id> sebesar goodsEstimate
//     (idempotency pay:<order_id>:goods)
//   - credit PLATFORM_HOLD sebesar goodsEstimate
//     (idempotency pay:<order_id>:goods:hold).
// Saldo dicek dulu; tidak cukup -> throw INSUFFICIENT_BALANCE (dengan
// balance + total di error, supaya route bisa menjawab 402 yang ramah;
// total di sini = ongkir + perkiraan barang).
// Dipanggil dalam transaksi yang sama dengan insert order, jadi order +
// potongan terjadi bersamaan atau tidak sama sekali. Bagi hasil ke
// driver dicatat saat COMPLETED oleh settleOrderPayment.
export async function chargeOrderAtBooking(client, order, customerId, total, goodsEstimate = 0) {
  const goods = Math.max(0, Math.round(Number(goodsEstimate) || 0));
  const grandTotal = total + goods;
  // Kunci Saldo pelanggan SEBELUM cek saldo (audit 6): tanpa ini dua
  // order Saldo bersamaan (atau order vs tip/penarikan) sama-sama
  // lolos cek dari saldo yang sama dan saldo bisa minus.
  await lockCustomerWallet(client, customerId);
  const balance = await ledgerBalance(client, `CUSTOMER_WALLET:${customerId}`);
  if (balance < grandTotal) {
    const err = new Error("INSUFFICIENT_BALANCE");
    err.code = "INSUFFICIENT_BALANCE";
    err.balance = balance;
    err.total = grandTotal;
    throw err;
  }
  await insertLedger(client, {
    account: `CUSTOMER_WALLET:${customerId}`,
    ref_type: "PAYMENT",
    ref_id: order.id,
    debit: total,
    idempotency_key: `pay:${order.id}`,
    description: `Bayar order ${order.id} dari Saldo (di awal)`,
  });
  await insertLedger(client, {
    account: "PLATFORM_HOLD",
    ref_type: "PAYMENT",
    ref_id: order.id,
    credit: total,
    idempotency_key: `pay:${order.id}:hold`,
    description: `Tahan bayar order ${order.id} sampai trip selesai`,
  });
  if (goods > 0) {
    await insertLedger(client, {
      account: `CUSTOMER_WALLET:${customerId}`,
      ref_type: "PAYMENT",
      ref_id: order.id,
      debit: goods,
      idempotency_key: `pay:${order.id}:goods`,
      description: `Tahan perkiraan harga barang order ${order.id} dari Saldo`,
    });
    await insertLedger(client, {
      account: "PLATFORM_HOLD",
      ref_type: "PAYMENT",
      ref_id: order.id,
      credit: goods,
      idempotency_key: `pay:${order.id}:goods:hold`,
      description: `Tahan perkiraan harga barang order ${order.id} sampai trip selesai`,
    });
  }
}

// ---------- bagi hasil saat trip selesai (Andrea 11 Des 2026) ----------
// Pelanggan Saldo sudah dipotong saat pesan (chargeOrderAtBooking) dan
// uangnya ditahan di PLATFORM_HOLD. Saat order COMPLETED, sistem otomatis
// membagi: driver (100-komisi)% tarif penuh sebelum diskon voucher,
// Tinulung menanggung 100% potongan voucher (sementara) — rumus yang sama
// dengan splitDriverShare. Entri:
//   - debit  PLATFORM_HOLD total (lepas tahan, settle:<order_id>:hold)
//   - credit DRIVER_PAYABLE:<driver_id> driverShare (settle:<order_id>:driver)
//   - credit PLATFORM komisi (settle:<order_id>:platform; negatif -> debit)
//   - credit PLATFORM biaya jasa (settle:<order_id>:appfee, ref_type APP_FEE)
// Harga barang (ITEM 6): bila ada tahan perkiraan barang, tahan itu
// dilepas juga — selisih kembali ke pelanggan, harga sebenarnya (tanpa
// komisi) ke driver; lihat blok goods di bawah.
// Idempotent (settle:<order_id>:hold): replay tidak membagi dua kali.
// Bila tidak ada tahan (bukan Saldo / order lama) atau belum ada driver,
// tidak ada yang dicatat. Throw bila gagal — pemanggil (transisi
// COMPLETED) membatalkan transisi supaya trip tidak selesai tanpa bayar.
//
// T-Food (Batch D, 11 Des 2026): total_fare mengandung uang makanan,
// jadi platformShare TIDAK boleh menelan harga makanan lagi. Komponen
// dari splitFoodOrderMoney (tinulung-merchant-money.js; komisi merchant
// 10% bawaan dari total makanan, voucher ongkir ditanggung Tinulung):
//   Saldo — debit PLATFORM_HOLD total (gerbang settle:<id>:hold),
//     kredit DRIVER_PAYABLE driverShare (settle:<id>:driver),
//     kredit MERCHANT_PAYABLE:<merchant_id> merchantNet
//       (settle:<id>:merchant),
//     kredit PLATFORM merchantCommission (settle:<id>:merchant-
//       commission, ref_type MERCHANT_COMMISSION),
//     kredit/debit PLATFORM rideCommission (settle:<id>:platform;
//       negatif = subsidi voucher),
//     kredit PLATFORM appFee (settle:<id>:appfee, ref_type APP_FEE).
//     Jumlah kredit bersih = total_fare persis.
//   Tunai — merchant TIDAK dikredit (driver menalangi merchantNet ke
//     warung dan memegang tunai pelanggan). Potongan hak Tinulung
//     diambil dari saldo driver (Andrea 11 Des 2026, dua kantong):
//     bonus dulu baru dompet, kredit PLATFORM — lihat settleCashOrder
//     di bawah. Ini MENGGANTIKAN debit DRIVER_PAYABLE Batch D untuk
//     T-Food Tunai (tidak dobel) dan kini juga berlaku Tunai non-food
//     (sebelumnya tidak dipotong). Saldo/QRIS tidak dipotong dari
//     saldo driver.
//   QRIS — TIDAK ada kredit merchant/driver: invoice QRIS belum live
//     dan tidak ada tahan PLATFORM_HOLD, jadi tidak ada uang yang bisa
//     dibagi; jangan karang entri sampai QRIS benar-benar live.
// Order T-Food lama tanpa kolom snapshot uang (migrasi 037): komponen
// diturunkan orderMerchantMoney dari fare_snapshot.food_order.total +
// persen bawaan 10. Non-food: perilaku persis seperti sebelum Batch D.
// Pemanggil (orders/[id] transisi COMPLETED) memanggil fungsi ini tanpa
// syarat metode bayar, jadi Tunai T-Food ikut ter-settle dari sini.
export async function settleOrderPayment(client, order) {
  const merchantMoney = orderMerchantMoney(order);
  if (order.payment_method === "Tunai") {
    return settleCashOrder(client, order);
  }
  if (order.payment_method !== "Saldo" || !order.driver_id) {
    return { settled: false, reason: "NOT_APPLICABLE", cash_commission: null };
  }
  const hold = await client.query(
    "SELECT 1 FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
    [`pay:${order.id}:hold`],
  );
  if (hold.rows.length === 0) return { settled: false, reason: "NO_HOLD" };
  const total = Number(order.total_fare) || 0;
  if (total <= 0) return { settled: false, reason: "INVALID_FARE" };
  const commissionPct = await getCommissionPercent(resolveServiceKey(order.service_type, order.variant), client);
  const appFee = orderAppFee(order);
  // T-Food: pisahkan uang makanan dari bagian perjalanan. Non-food:
  // splitDriverShare apa adanya (regresi angka dijaga skrip uji).
  let driverShare;
  let platformShare;
  let commissionPart;
  let food = null;
  if (merchantMoney) {
    if (!merchantMoney.merchantId) {
      const err = new Error("MERCHANT_ID_REQUIRED");
      err.code = "MERCHANT_ID_REQUIRED";
      throw err;
    }
    food = splitFoodOrderMoney({
      foodTotal: merchantMoney.foodTotal,
      commissionPct: merchantMoney.commissionPercent,
      fullFare: orderFullFare(order),
      totalFare: total,
      appFee,
      driverCommissionPct: commissionPct,
    });
    // Snapshot kolom order menang atas hitung ulang (audit): bila kolom
    // merchant_* terisi, komisi/bersihnya yang dipakai (net + komisi =
    // foodTotal menurut konstruksi orders route/migrasi 037, jadi
    // jumlah kredit bersih tetap = total_fare persis).
    if (order.merchant_food_total != null) {
      food = {
        ...food,
        merchantCommission: merchantMoney.commissionAmount,
        merchantNet: merchantMoney.netAmount,
      };
    }
    driverShare = food.driverShare;
    commissionPart = food.rideCommission;
    platformShare = food.merchantCommission + food.rideCommission + food.appFee;
  } else {
    ({ driverShare, platformShare } = splitDriverShare({
      fullFare: orderFullFare(order),
      totalFare: total,
      commissionPct,
    }));
    commissionPart = platformShare - appFee;
  }
  const holdOut = await insertLedger(client, {
    account: "PLATFORM_HOLD",
    ref_type: "PAYMENT",
    ref_id: order.id,
    debit: total,
    idempotency_key: `settle:${order.id}:hold`,
    description: `Lepas tahan bayar order ${order.id}`,
  });
  if (!holdOut) return { settled: false, reason: "ALREADY_SETTLED" };
  await insertLedger(client, {
    account: `DRIVER_PAYABLE:${order.driver_id}`,
    ref_type: "PAYMENT",
    ref_id: order.id,
    credit: driverShare,
    idempotency_key: `settle:${order.id}:driver`,
    description: `Bagi hasil order ${order.id}`,
  });
  if (food) {
    await insertLedger(client, {
      account: `MERCHANT_PAYABLE:${merchantMoney.merchantId}`,
      ref_type: "PAYMENT",
      ref_id: order.id,
      credit: food.merchantNet,
      idempotency_key: `settle:${order.id}:merchant`,
      description: `Hak bersih merchant order ${order.id}`,
    });
    await insertLedger(client, {
      account: "PLATFORM",
      ref_type: "MERCHANT_COMMISSION",
      ref_id: order.id,
      credit: food.merchantCommission,
      idempotency_key: `settle:${order.id}:merchant-commission`,
      description: `Komisi merchant order ${order.id}`,
    });
  }
  await insertLedger(client, {
    account: "PLATFORM",
    ref_type: "PAYMENT",
    ref_id: order.id,
    ...(commissionPart >= 0 ? { credit: commissionPart } : { debit: -commissionPart }),
    idempotency_key: `settle:${order.id}:platform`,
    description: `Komisi platform order ${order.id}`,
  });
  if (appFee > 0) {
    await insertLedger(client, {
      account: "PLATFORM",
      ref_type: "APP_FEE",
      ref_id: order.id,
      credit: appFee,
      idempotency_key: `settle:${order.id}:appfee`,
      description: `Biaya jasa aplikasi order ${order.id}`,
    });
  }
  // Harga barang T-Mart/T-Shop yang ditahan di muka (ITEM 6, 11 Des
  // 2026): perkiraan sudah ditahan di PLATFORM_HOLD
  // (pay:<order_id>:goods:hold). Saat COMPLETED:
  //   - debit  PLATFORM_HOLD perkiraan (lepas tahan,
  //     settle:<order_id>:goods:hold)
  //   - credit CUSTOMER_WALLET selisih bila harga sebenarnya LEBIH
  //     MURAH dari perkiraan (settle:<order_id>:goods:refund)
  //   - credit DRIVER_PAYABLE harga sebenarnya — PENUH, tanpa komisi
  //     (harga barang bukan tarif; Tinulung tidak mengambil komisi
  //     dari harga barang) — settle:<order_id>:goods:driver.
  // Bila harga sebenarnya MELEBIHI perkiraan, driver hanya menerima
  // perkiraan (yang ditahan); selisihnya TIDAK ditagihkan otomatis ke
  // pelanggan — menunggu keputusan Andrea (terlihat dari
  // goods_actual vs goods_estimate di order).
  // Bila tahan barang ada tapi harga sebenarnya belum diisi driver,
  // THROW — pemanggil membatalkan transisi COMPLETED (order tetap
  // IN_TRIP, driver bisa mengisi dulu). Bila tidak ada tahan barang
  // (bukan Saldo / tanpa perkiraan / order lama), lewati.
  let goodsSettled = null;
  const goodsHold = await client.query(
    "SELECT 1 FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
    [`pay:${order.id}:goods:hold`],
  );
  if (goodsHold.rows.length > 0) {
    const estimate = Number(order.goods_estimate) || 0;
    const snap = parseSnapshot(order);
    const actualRaw = snap?.goods_actual;
    const actual = actualRaw != null ? Number(actualRaw) : null;
    if (actual == null || !Number.isFinite(actual) || actual < 0) {
      const err = new Error("GOODS_PRICE_REQUIRED");
      err.code = "GOODS_PRICE_REQUIRED";
      throw err;
    }
    const goodsOut = await insertLedger(client, {
      account: "PLATFORM_HOLD",
      ref_type: "PAYMENT",
      ref_id: order.id,
      debit: estimate,
      idempotency_key: `settle:${order.id}:goods:hold`,
      description: `Lepas tahan harga barang order ${order.id}`,
    });
    if (goodsOut) {
      const payActual = Math.min(actual, estimate);
      if (actual < estimate) {
        await insertLedger(client, {
          account: `CUSTOMER_WALLET:${order.customer_id}`,
          ref_type: "REFUND",
          ref_id: order.id,
          credit: estimate - actual,
          idempotency_key: `settle:${order.id}:goods:refund`,
          description: `Kembalian harga barang order ${order.id}`,
        });
      }
      if (payActual > 0) {
        await insertLedger(client, {
          account: `DRIVER_PAYABLE:${order.driver_id}`,
          ref_type: "PAYMENT",
          ref_id: order.id,
          credit: payActual,
          idempotency_key: `settle:${order.id}:goods:driver`,
          description: `Harga barang order ${order.id}`,
        });
      }
      goodsSettled = {
        estimate,
        actual,
        refunded: Math.max(0, estimate - actual),
        driverGoods: payActual,
        excess: Math.max(0, actual - estimate),
      };
    } else {
      // Replay: tahan barang sudah pernah dilepas (settle sebelumnya).
      goodsSettled = { estimate, actual, refunded: 0, driverGoods: 0, excess: Math.max(0, actual - estimate), replay: true };
    }
  }
  return {
    settled: true,
    driverShare,
    platformShare,
    merchant: food
      ? {
          merchantId: merchantMoney.merchantId,
          merchantNet: food.merchantNet,
          merchantCommission: food.merchantCommission,
          rideCommission: food.rideCommission,
        }
      : null,
    goods: goodsSettled,
    cash_commission: null,
  };
}

// Settle order Tunai saat COMPLETED (saldo driver dua kantong,
// Andrea 11 Des 2026): pelanggan membayar tunai ke driver, jadi hak
// Tinulung dipotong dari saldo driver — BONUS dulu, baru DOMPET —
// dan dikredit ke PLATFORM. Jumlahnya commissionDueForOrder:
//   - non-food: tarif penuh - bagian driver (T-Bike 16.250 -> 812);
//     sebelumnya Tunai non-food tidak dipotong sama sekali.
//   - T-Food: komisi merchant + komisi ongkir + biaya jasa (Batch D,
//     patokan 7.600) — MENGGANTIKAN debit DRIVER_PAYABLE Batch D,
//     tidak dobel; merchant tetap tidak dikredit (sudah ditalangi
//     driver di warung).
// Idempoten per kantong: cash-commission:<order_id>:bonus|wallet|
// platform. Replay mengembalikan sumber potongan yang sudah tercatat
// tanpa memotong lagi. Saldo berubah di tengah trip / kurang saat
// selesai: potong bonus+dompet semampunya, sisa tetap mendebit
// dompet sampai minus (utang) — penyelesaian order TIDAK gagal
// karenanya. Potongan negatif (voucher T-Food besar) dikredit ke
// dompet (subsidi Tinulung, perilaku Batch D lama). Order Saldo/QRIS
// tidak pernah masuk sini.
async function settleCashOrder(client, order) {
  if (!order.driver_id) {
    return { settled: false, reason: "NO_DRIVER", cash_commission: null };
  }
  const total = Number(order.total_fare) || 0;
  if (total <= 0) {
    return { settled: false, reason: "INVALID_FARE", cash_commission: null };
  }
  await lockDriverBalance(client, order.driver_id);
  // Reserve payout dibaca di bawah kunci yang sama supaya angkanya
  // konsisten, tetapi TIDAK membatasi potongan dan tidak disentuh:
  // potongan penuh tetap bonus-dulu-baru-dompet (dompet boleh minus /
  // di bawah reserve), permintaan REQUESTED tetap utuh untuk dibayar
  // admin dari reserve-nya (klaster D).
  const { reserve: payoutReserve } = await driverPayoutReserve(client, order.driver_id);
  const existing = await readCashCommission(client, order.id);
  const commissionPct = await getCommissionPercent(
    resolveServiceKey(order.service_type, order.variant),
    client,
  );
  const due = commissionDueForOrder(order, {
    commissionPct,
    appFee: orderAppFee(order),
  });
  const merchant = due.isFood
    ? {
        merchantId: due.merchantId,
        merchantNet: due.merchantNet,
        merchantCommission: due.merchantCommission,
        rideCommission: due.rideCommission,
        cashDeductions: due.amount,
      }
    : null;
  if (existing) {
    return {
      settled: false,
      reason: "ALREADY_SETTLED",
      driverShare: due.driverShare,
      platformShare: existing.amount,
      merchant,
      goods: null,
      cash_commission: existing,
      payout_reserve: payoutReserve,
    };
  }
  const bonus = await ledgerBalance(client, driverBonusAccount(order.driver_id));
  const plan = planCashCommission({ amount: due.amount, bonus });
  const keys = cashCommissionKeys(order.id);
  if (plan.from_bonus > 0) {
    await insertLedger(client, {
      account: driverBonusAccount(order.driver_id),
      ref_type: "CASH_COMMISSION",
      ref_id: order.id,
      debit: plan.from_bonus,
      idempotency_key: keys.bonus,
      description: `Potongan order Tunai ${order.id} dari saldo bonus`,
    });
  }
  if (plan.from_wallet !== 0) {
    await insertLedger(client, {
      account: driverWalletAccount(order.driver_id),
      ref_type: "CASH_COMMISSION",
      ref_id: order.id,
      ...(plan.from_wallet > 0
        ? { debit: plan.from_wallet }
        : { credit: -plan.from_wallet }),
      idempotency_key: keys.wallet,
      description:
        plan.from_wallet > 0
          ? `Potongan order Tunai ${order.id} dari dompet driver`
          : `Subsidi voucher order Tunai ${order.id} ke dompet driver`,
    });
  }
  if (plan.amount !== 0) {
    await insertLedger(client, {
      account: "PLATFORM",
      ref_type: "CASH_COMMISSION",
      ref_id: order.id,
      ...(plan.amount > 0 ? { credit: plan.amount } : { debit: -plan.amount }),
      idempotency_key: keys.platform,
      description: `Potongan order Tunai ${order.id}`,
    });
  }
  return {
    settled: true,
    driverShare: due.driverShare,
    platformShare: plan.amount,
    merchant,
    goods: null,
    cash_commission: plan,
    payout_reserve: payoutReserve,
  };
}

// ---------- batal order (dipakai PATCH status + POST /cancel) ----------
// Hanya dari SCHEDULED/SEARCHING/ASSIGNED/ARRIVED — kecuali opsi
// allowInTrip (jalur fake-order saja, klaster C poin 11: trip yang
// sudah IN_TRIP pun diakhiri sebagai CANCELLED cancel_reason
// 'FAKE_ORDER', tanpa potongan saldo driver; refund Saldo pelanggan
// mengikuti pola batal yang sama di bawah). SCHEDULED bisa dibatalkan
// sebelum diaktifkan (belum ada driver, belum ada pembayaran Saldo yang
// tercatat — refund di bawah tetap aman karena memeriksa ledger dulu).
// Bayar di awal (Andrea 11 Des 2026): order Saldo sudah dipotong saat
// dibuat dan uangnya ditahan di PLATFORM_HOLD; bagi hasil baru dicatat
// saat COMPLETED, jadi saat batal yang dibalik hanya potongan + tahan.
// Bila order sudah dibayar Saldo (ada entri ledger pay:<order_id>),
// refund penuh ke dompet pelanggan dengan idempotency key
// refund:<order_id>. Tunai/QRIS tidak di-refund lewat jalur ini
// (tunai belum dibayar; QRIS belum live).
// Merchant T-Food (Batch D): TIDAK ada entri merchant saat batal —
// kredit MERCHANT_PAYABLE / potongan Tunai hanya dicatat saat
// COMPLETED (settleOrderPayment), dan batal hanya bisa dari status
// sebelum selesai (SCHEDULED/SEARCHING/ASSIGNED/ARRIVED), jadi belum
// ada hak merchant yang perlu dibalik; refund Saldo di bawah sudah
// mengembalikan total_fare PENUH (termasuk uang makanan) ke pelanggan.
// Celah jujur: order Tunai yang batal dari ARRIVED setelah driver
// menalangi merchantNet ke warung tidak punya jalur pengembalian
// talangan di sistem (tidak ada entri ledger untuk talangan itu) —
// penyelesaian manual di luar sistem sampai ada keputusan Andrea.
// Voucher (ITEM 12, 11 Des 2026): pemakaian voucher dicatat saat order
// dibuat (tinulung_promo_redemptions, migrasi 016); order batal =
// baris redemption order itu DIHAPUS dalam transaksi yang sama, jadi
// hak pakai voucher kembali (batas 1x/hari diskon Rp5.000 dan
// 1x-seumur-hidup diskon 50% pengguna baru di tinulung-promos.js
// murni dihitung dari keberadaan baris redemption). Berlaku semua
// metode bayar, bukan hanya Saldo.
export async function cancelOrderInTx(client, order, actor, options = {}) {
  const { allowInTrip = false, cancelReason = null, note = null } = options;
  const cancellable = allowInTrip
    ? ["SCHEDULED", "SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"]
    : ["SCHEDULED", "SEARCHING", "ASSIGNED", "ARRIVED"];
  if (!cancellable.includes(order.status)) {
    const err = new Error(`Order berstatus ${order.status} tidak bisa dibatalkan.`);
    err.code = "INVALID_TRANSITION";
    throw err;
  }
  const { rows } = await client.query(
    `UPDATE tinulung_orders
        SET status = 'CANCELLED', cancelled_at = now(), version = version + 1,
            cancel_reason = COALESCE($3, cancel_reason),
            updated_at = now()
      WHERE id = $1 AND status = $2
      RETURNING *`,
    [order.id, order.status, cancelReason],
  );
  if (rows.length === 0) {
    const err = new Error("Order sudah berubah status (coba lagi).");
    err.code = "VERSION_CONFLICT";
    throw err;
  }
  const updated = rows[0];

  let refunded = false;
  if (order.payment_method === "Saldo") {
    const paid = await client.query(
      "SELECT 1 FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
      [`pay:${order.id}`],
    );
    if (paid.rows.length > 0) {
      const total = Number(order.total_fare) || 0;
      // Refund penuh total_fare (termasuk biaya jasa) + lepas tahan.
      const credit = await insertLedger(client, {
        account: `CUSTOMER_WALLET:${order.customer_id}`,
        ref_type: "REFUND",
        ref_id: order.id,
        credit: total,
        idempotency_key: `refund:${order.id}`,
        description: `Refund pembatalan order ${order.id}`,
      });
      if (credit) {
        await insertLedger(client, {
          account: "PLATFORM_HOLD",
          ref_type: "REFUND",
          ref_id: order.id,
          debit: total,
          idempotency_key: `refund:${order.id}:hold`,
          description: `Lepas tahan bayar order ${order.id} (batal)`,
        });
        refunded = true;
      } else {
        refunded = true; // refund sudah pernah dicatat (replay)
      }
    }
    // Perkiraan harga barang yang ditahan di muka (ITEM 6, 11 Des
    // 2026): kembali penuh ke Saldo pelanggan + lepas tahan — barang
    // belum diterima, jadi tidak ada yang diteruskan ke driver
    // (harga sebenarnya baru dipakai saat COMPLETED).
    const goodsPaid = await client.query(
      "SELECT 1 FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
      [`pay:${order.id}:goods`],
    );
    if (goodsPaid.rows.length > 0) {
      const estimate = Number(order.goods_estimate) || 0;
      const goodsCredit = await insertLedger(client, {
        account: `CUSTOMER_WALLET:${order.customer_id}`,
        ref_type: "REFUND",
        ref_id: order.id,
        credit: estimate,
        idempotency_key: `refund:${order.id}:goods`,
        description: `Refund perkiraan harga barang order ${order.id} (batal)`,
      });
      if (goodsCredit) {
        await insertLedger(client, {
          account: "PLATFORM_HOLD",
          ref_type: "REFUND",
          ref_id: order.id,
          debit: estimate,
          idempotency_key: `refund:${order.id}:goods:hold`,
          description: `Lepas tahan harga barang order ${order.id} (batal)`,
        });
      }
      refunded = true;
    }
  }

  // Kembalikan hak pakai voucher (ITEM 12, 11 Des 2026): hapus baris
  // redemption order ini dalam transaksi pembatalan yang sama (klien
  // yang sama dengan jalur refund di atas) — batal + voucher kembali
  // terjadi bersamaan atau tidak sama sekali. Idempoten: order tanpa
  // voucher = 0 baris terhapus, bukan error; batal ganda tidak sampai
  // ke sini (status CANCELLED ditolak di atas). Dijaga to_regclass
  // seperti promoTableExists di tinulung-promos.js: bila migrasi 016
  // belum diterapkan, tabel belum ada dan pembatalan order biasa
  // TIDAK boleh ikut gagal karenanya. fare_snapshot.promo di order
  // sengaja dibiarkan (catatan historis diskon yang sempat dipakai).
  // Kembalikan kuota promo warung (Batch F Fase 2): order batal
  // sebelum selesai (tolak warung/timeout/pelanggan/admin — semua
  // jalur lewat fungsi ini) mengembalikan satu kuota promo yang
  // diklaim saat order dibuat, tepat sekali (penanda
  // merchant_promo_quota_released_at). Order tanpa promo dilewati
  // tanpa query tambahan.
  const merchantPromoReleased = await releaseMerchantPromoQuotaForOrder(
    (text, params) => client.query(text, params),
    order,
  );

  let promoReleased = false;
  const promoTbl = await client.query(
    "SELECT to_regclass('public.tinulung_promo_redemptions') AS tbl",
  );
  if (promoTbl.rows[0]?.tbl) {
    const del = await client.query(
      "DELETE FROM tinulung_promo_redemptions WHERE order_id = $1",
      [order.id],
    );
    promoReleased = del.rowCount > 0;
  }

  await writeStateLog(client, {
    order_id: order.id,
    from_status: order.status,
    to_status: "CANCELLED",
    actor_id: actor?.id ?? null,
    actor_role: actor?.role ?? null,
    note: note ?? (refunded ? "Dibatalkan; saldo dikembalikan penuh." : "Dibatalkan."),
  });
  return {
    order: updated,
    refunded,
    promo_released: promoReleased,
    merchant_promo_released: merchantPromoReleased,
  };
}

// ---------- poin pelanggan ----------
// Aturan poin (ditiru dari toko Bakulanku, diputuskan 10 Des 2026):
//   * Daftar akun baru          : +100 poin (SIGNUP, sekali per akun).
//   * Belanja (order COMPLETED) : +1 poin per Rp1.000 total tarif
//                                 (T-Food: tanpa total harga makanan).
//   * Tukar poin ke Saldo       : 100 poin = Rp1.000 (min. 100,
//                                 kelipatan 100).
// Pola sama seperti ledger uang: saldo otoritatif = SUM(points),
// idempotency_key unik (replay aman), balance_after = snapshot saldo
// setelah entri ini. Pemberian poin TIDAK PERNAH menggagalkan alur
// utama — pemanggil membungkusnya best-effort (try/catch) bila perlu.
export const POINTS_SIGNUP_BONUS = 100;
export const POINTS_EARN_PER_RUPIAH = 1000; // 1 poin per Rp1.000
export const POINTS_REDEEM_UNIT = 100; // 100 poin ...
export const POINTS_REDEEM_VALUE = 1000; // ... = Rp1.000 Saldo

// Serialisasi satu entri poin untuk riwayat pelanggan. Tanpa info
// pendapatan driver atau akun pihak lain — hanya poin milik sendiri.
export function serializePointEntry(row) {
  if (!row) return null;
  return {
    id: row.id,
    entry_type: row.entry_type ?? null,
    ref_type: row.ref_type ?? null,
    ref_id: row.ref_id ?? null,
    points: Number(row.points) || 0,
    balance_after: Number(row.balance_after) || 0,
    description: row.description ?? null,
    created_at: row.created_at ?? null,
  };
}

export async function pointsBalance(clientOrQueryFn, userId) {
  const q =
    typeof clientOrQueryFn === "function"
      ? clientOrQueryFn
      : (text, params) => clientOrQueryFn.query(text, params);
  const { rows } = await q(
    "SELECT COALESCE(SUM(points), 0)::bigint AS balance FROM tinulung_point_entries WHERE user_id = $1",
    [userId],
  );
  return Number(rows[0]?.balance ?? 0);
}

// Catat satu entri poin (+dapat / -tukar). Kunci baris user dulu supaya
// balance_after konsisten antar pemberian bersamaan. Idempotency:
// ON CONFLICT DO NOTHING -> mengembalikan null bila key sudah pernah
// dicatat (replay). Error lain (mis. tabel belum ada) dilempar apa
// adanya — pemanggil yang memutuskan best-effort vs gagal.
export async function awardPoints(client, { userId, points, entryType, refType, refId, idempotencyKey, description = null }) {
  const q =
    typeof client === "function"
      ? client
      : (text, params) => client.query(text, params);
  await q("SELECT id FROM tinulung_users WHERE id = $1 FOR UPDATE", [userId]);
  const { rows } = await q(
    `INSERT INTO tinulung_point_entries
       (user_id, entry_type, ref_type, ref_id, points, balance_after, idempotency_key, description)
     VALUES ($1, $2, $3, $4, $5, 0, $6, $7)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING *`,
    [userId, entryType, refType, refId ?? null, points, idempotencyKey, description],
  );
  const entry = rows[0] ?? null;
  if (!entry) return null; // sudah pernah dicatat (replay idempotency key)
  const balance = await pointsBalance(q, userId);
  const updated = await q(
    "UPDATE tinulung_point_entries SET balance_after = $2 WHERE id = $1 RETURNING *",
    [entry.id, balance],
  );
  return updated.rows[0] ?? entry;
}

// Poin order SELESAI: floor(dasar / 1000), dasar = total_fare dikurangi
// total harga makanan T-Food (fare_snapshot.food_order.total, ITEM 13
// 11 Des 2026) — poin hanya dari ongkir + biaya jasa seperti layanan
// lain, bukan dari harga makanan (makanan Rp50.000 + ongkir Rp10.000 +
// biaya jasa Rp2.000 -> dasar Rp12.000 -> 12 poin, bukan 62). Biaya
// jasa Rp2.000 TETAP termasuk dasar (belum diputuskan Andrea untuk
// dikeluarkan). Order non-food: food_order kosong -> dasar = total_fare
// seperti sebelumnya. Dasar di bawah Rp1.000 -> 0 poin, tanpa entri.
// Key idempotency per order: order yang sama tidak memberi poin dua kali.
export async function awardOrderPoints(client, order) {
  const total = Number(order?.total_fare) || 0;
  const base = Math.max(0, total - orderFoodTotal(order));
  const points = Math.floor(base / POINTS_EARN_PER_RUPIAH);
  if (points <= 0) return null;
  return awardPoints(client, {
    userId: order.customer_id,
    points,
    entryType: "EARN",
    refType: "ORDER",
    refId: order.id,
    idempotencyKey: `points:order:${order.id}`,
    description: `Poin order ${order.id}`,
  });
}

// Bonus daftar +100 poin (SIGNUP, sekali per akun — key per user).
export async function awardSignupBonus(client, userId) {
  return awardPoints(client, {
    userId,
    points: POINTS_SIGNUP_BONUS,
    entryType: "SIGNUP",
    refType: "SIGNUP",
    refId: userId,
    idempotencyKey: `points:signup:${userId}`,
    description: "Bonus daftar Tinulung",
  });
}

export { query, withTransaction };
