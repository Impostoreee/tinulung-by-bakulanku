// POST /api/tinulung/orders — buat order (pelanggan).
// GET  /api/tinulung/orders?customer_id=&status=&page=&limit= — daftar order
//      milik pelanggan (anti-IDOR: customer_id harus sama dengan id sesi).
//
// Paket B batch kritis (11 Des 2026):
// #3 distance_km klien dicek kewajarannya terhadap garis lurus
//    jemput -> stop(s) -> tujuan (lantai/plafon di
//    app/lib/tinulung-order-guard.js); koordinat jemput/tujuan/stop
//    memang sudah wajib valid, jadi tidak ada jalur "koordinat
//    tidak lengkap lolos diam-diam" untuk order berbayar.
// #4 idempotency_key (UUID per niat order, opsional untuk klien
//    lama): kunci sama + pelanggan sama -> order yang sama
//    dikembalikan (200, idempotent_replay: true), tanpa potongan
//    Saldo kedua. Butuh migrasi 042 sebelum deploy.
//
// Jalur A perbaikan bug T-Merchant (12 Des 2026):
// #1 payment QRIS ditolak (invoice+callback order belum live,
//    settle QRIS nol di semua layanan) — pilih Saldo/Tunai.
//    Tip/top-up QRIS berinvoice sendiri tidak disentuh.
// #2 pickup T-Food dipaksa koordinat + alamat merchant dari DB
//    (pickup klien diabaikan), jarak klaim dicek ulang terhadap
//    titik merchant; warung tanpa koordinat tidak tampil/tidak
//    bisa dipesan (checklist koordinat di merchant-hours).
// #8 batas order aktif + laju order per pelanggan, batas
//    item/qty/total aman int (400, bukan 500 overflow).
// #14 insert SELALU dalam transaksi: kunci baris user, cek
//    idempotency + spam, lalu untuk T-Food baca ulang merchant
//    + menu FOR UPDATE (harga/status/buka/koordinat/komisi)
//    di transaksi yang sama sebelum insert.
import {
  ok,
  fail,
  readJson,
  pagination,
  pageMeta,
  serializeOrder,
  writeStateLog,
  chargeOrderAtBooking,
  dbErrorResponse,
  isValidLatLng,
} from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr, promoErrorMessage } from "../../../lib/i18n/server-errors";
import { requireCustomer, isAdmin } from "../../../lib/tinulung-auth.js";
import { assertDeviceNotBlocked, assertOrderNotRestricted, recordDeviceSignal, normalizeDeviceSignals } from "../../../lib/tinulung-fake-order.js";
import { clientIp } from "../../../lib/tinulung-auth-rate-limit.js";
import { query, withTransaction } from "../../../lib/tinulung-db.js";
import { resolveServiceKey, calculateFare, FALLBACK_TARIFFS, DERIVED_TARIFFS, APP_FEE, getCommissionPercent } from "../../../lib/tinulung-fare.js";
import { commissionDueForOrder } from "../../../lib/tinulung-driver-balance.js";
import { SERVICES_PUBLIC as SERVICES } from "../../../lib/services-public.js";
import {
  isComingSoonServiceKey,
  comingSoonServiceName,
} from "../../../lib/tinulung-coming-soon.js";
import { findPromo, calculateDiscount } from "../../../lib/promos.js";
import { validatePromoForUser, recordPromoRedemption } from "../../../lib/tinulung-promos.js";
import {
  tampilKePelanggan,
  merchantHasValidCoords,
} from "../../../lib/tinulung-merchant-hours.js";
import { merchantRespondDeadline } from "../../../lib/tinulung-merchant-orders.js";
import { merchantMoneySnapshot } from "../../../lib/tinulung-merchant-money.js";
import {
  getMerchantPromoById,
  isMerchantPromoLive,
  merchantPromoDiscount,
  merchantPromoSnapshot,
  claimMerchantPromoQuota,
} from "../../../lib/tinulung-merchant-promo.js";
import { notifyMerchantNewOrder } from "../../../lib/tinulung-push.js";
import {
  straightLineKm,
  checkDistanceClaim,
  isValidIdempotencyKey,
  checkOrderPaymentMethod,
  ORDER_PAYMENT_METHODS_AVAILABLE,
  normalizeFoodItems,
  checkOrderSpam,
  ACTIVE_ORDER_STATUSES,
  ORDER_RATE_LIMIT_WINDOW_MINUTES,
  MAX_ACTIVE_ORDERS_PER_CUSTOMER,
  MAX_FOOD_DISTINCT_ITEMS,
  MAX_FOOD_QTY_PER_ITEM,
  MAX_FOOD_TOTAL_QTY,
  MAX_ORDER_TOTAL_RUPIAH,
  MAX_ORDER_DURATION_MIN,
  isSafeOrderTotalRupiah,
} from "../../../lib/tinulung-order-guard.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { customer } = auth;
  const body = await readJson(request);
  try { await assertDeviceNotBlocked(request, body); } catch (err) { return dbErrorResponse(err, lang); }

  // Idempotency (Paket B #4): kunci terikat pelanggan sesi — kunci
  // pelanggan lain tidak pernah mengembalikan order orang lain.
  // Replay dicek SEBELUM validasi lain: niat yang sama harus
  // mengembalikan order yang sudah tercipta apa adanya, walau
  // keadaan berubah sejak itu (warung tutup, voucher habis, dsb.)
  // dan walau dispatch sebelumnya gagal (order tetap SEARCHING).
  // Order CANCELLED tidak menahan kunci (indeks parsial 042):
  // sesudah batal, kunci yang sama boleh menjadi order baru.
  const rawIdempotencyKey =
    body.idempotency_key != null && String(body.idempotency_key).trim() !== ""
      ? String(body.idempotency_key).trim()
      : null;
  if (rawIdempotencyKey != null && !isValidIdempotencyKey(rawIdempotencyKey)) {
    return fail(
      serverErr(lang, "srv.order.idempotency_key_invalid"),
      400,
      "INVALID_IDEMPOTENCY_KEY",
    );
  }
  const idempotencyKey = rawIdempotencyKey;
  const findIdempotentOrder = async () => {
    if (!idempotencyKey) return null;
    const { rows } = await query(
      `SELECT * FROM tinulung_orders
        WHERE customer_id = $1 AND idempotency_key = $2
          AND status <> 'CANCELLED'
        ORDER BY created_at DESC LIMIT 1`,
      [customer.id, idempotencyKey],
    );
    return rows[0] ?? null;
  };
  if (idempotencyKey) {
    try {
      const existing = await findIdempotentOrder();
      if (existing) {
        return ok(
          { order: serializeOrder(existing), idempotent_replay: true },
          200,
        );
      }
    } catch (err) {
      return dbErrorResponse(err, lang);
    }
  }

  // Batasan sementara fake-order hybrid (laporan pertama): login
  // boleh, membuat order baru ditolak server sampai batasan
  // terangkat admin atau kedaluwarsa 7 hari. Replay idempoten order
  // yang sudah tercipta di atas tidak kena batasan ini.
  try {
    await assertOrderNotRestricted(customer.id);
  } catch (err) {
    if (err.code === "ORDER_RESTRICTED") {
      return fail(
        serverErr(lang, "srv.fake_order.order_restricted", {
          until: new Date(err.restrictedUntil).toLocaleString(lang === "en" ? "en-GB" : "id-ID", { timeZone: "Asia/Jakarta" }),
        }),
        403,
        "ORDER_RESTRICTED",
      );
    }
    return dbErrorResponse(err, lang);
  }

  const serviceKey = resolveServiceKey(body.service_type, body.variant);
  if (!serviceKey) {
    return fail(
      serverErr(lang, "srv.order.invalid_service"),
      400,
      "INVALID_SERVICE",
    );
  }
  // Gerbang Coming Soon (1 Jan 2027, Diioskyy): order BARU untuk
  // 12 varian Coming Soon (semua T-Delivere, T-Food, T-Mart,
  // T-Shop) ditolak jujur di sini — sebelum validasi pembayaran,
  // tahan Saldo, dan INSERT. Replay idempoten order lama di atas
  // tidak kena gerbang ini; order lama/aktif, cancel, chat,
  // dispatch, dan penyelesaian trip tidak diubah. Membuka lagi
  // cukup menghapus flag comingSoon di services-public.js.
  if (isComingSoonServiceKey(serviceKey)) {
    return fail(
      serverErr(lang, "srv.order.service_coming_soon", {
        service: comingSoonServiceName(serviceKey) ?? serviceKey,
      }),
      400,
      "SERVICE_COMING_SOON",
    );
  }
  const paymentMethod = String(body.payment_method ?? "").trim();
  // Jalur A #1: QRIS order belum live (settle nol) — tolak jujur,
  // arahkan ke Saldo/Tunai. Metode tak dikenal tetap INVALID.
  const paymentCheck = checkOrderPaymentMethod(paymentMethod);
  if (!paymentCheck.ok && paymentCheck.reason === "QRIS_UNAVAILABLE") {
    return fail(serverErr(lang, "srv.order.qris_unavailable"), 400, "QRIS_UNAVAILABLE");
  }
  if (!paymentCheck.ok) {
    return fail(serverErr(lang, "srv.order.invalid_payment", { methods: ORDER_PAYMENT_METHODS_AVAILABLE.join(", ") }), 400, "INVALID_PAYMENT");
  }
  const isFood = serviceKey === "tfood";
  // Jalur A #2: pickup T-Food TIDAK diambil dari klien — diisi
  // dari baris merchant sesudah validasi DB di bawah. Klien lama
  // yang mengirim pickup apa pun diabaikan; klien yang tidak
  // mengirim pickup sama sekali juga sah untuk T-Food.
  let pickupLat = Number(body.pickup_lat);
  let pickupLng = Number(body.pickup_lng);
  let pickupAddress = body.pickup_address;
  const destLat = Number(body.destination_lat);
  const destLng = Number(body.destination_lng);
  if ((!isFood && !isValidLatLng(pickupLat, pickupLng)) || !isValidLatLng(destLat, destLng)) {
    return fail(serverErr(lang, "srv.order.invalid_location"), 400, "INVALID_LOCATION");
  }
  if ((!isFood && !body.pickup_address) || !body.destination_address) {
    return fail(serverErr(lang, "srv.order.invalid_address"), 400, "INVALID_ADDRESS");
  }
  // Pemberhentian / multi-stop (maks 5, Andrea 11 Des 03:38 WIB):
  // tiap stop wajib alamat + koordinat valid; disimpan apa adanya
  // (JSONB) supaya driver + admin + pelanggan melihat rute yang sama.
  const rawStops = body.stops == null ? [] : body.stops;
  if (!Array.isArray(rawStops) || rawStops.length > 5) {
    return fail(serverErr(lang, "srv.order.invalid_stops"), 400, "INVALID_STOPS");
  }
  const stops = [];
  for (const st of rawStops) {
    const addr = st && typeof st.address === "string" ? st.address.trim() : "";
    const lat = st ? Number(st.lat) : NaN;
    const lng = st ? Number(st.lng) : NaN;
    if (!addr || !isValidLatLng(lat, lng)) {
      return fail(serverErr(lang, "srv.order.invalid_stops"), 400, "INVALID_STOPS");
    }
    stops.push({ address: addr, lat, lng });
  }
  if (isFood && stops.length > 0) {
    return fail(serverErr(lang, "srv.food.order_stops_not_allowed"), 400, "INVALID_STOPS");
  }
  const distanceKm = Number(body.distance_km);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return fail(serverErr(lang, "srv.order.invalid_distance"), 400, "INVALID_DISTANCE");
  }
  // Kewajaran jarak (Paket B #3): koordinat jemput/stop/tujuan di
  // atas sudah wajib valid, jadi garis lurus selalu bisa dihitung —
  // tidak ada order berbayar yang lolos tanpa koordinat. Klaim di
  // bawah lantai min(0,85 x lurus, lurus - 0,5 km) atau di atas
  // plafon max(2,5 x lurus, lurus + 3 km) ditolak; tarif tetap
  // dari jarak klaim yang lolos. Rute server-side (TomTom dengan
  // kunci server terpisah) adalah opsi penguat berikutnya — kunci
  // TomTom klien TIDAK dipakai di server.
  // T-Food: kewajaran jarak dinilai sesudah pickup dipaksa ke
  // koordinat merchant (di bawah) — klaim jarak dari titik
  // jemput karangan klien tidak boleh menentukan ongkir.
  const straightKm = isFood
    ? null
    : straightLineKm([
        { lat: pickupLat, lng: pickupLng },
        ...stops,
        { lat: destLat, lng: destLng },
      ]);
  if (!isFood && !checkDistanceClaim(distanceKm, straightKm).ok) {
    return fail(
      serverErr(lang, "srv.order.distance_unreasonable"),
      400,
      "DISTANCE_UNREASONABLE",
    );
  }
  // Batas layanan baru (DIPUTUSKAN 10 Des 2026):
  // - T-Delivere Hemat (Same Day): maks jarak 15 km, maks berat 5 kg.
  // - T-Mart / T-Shop: nama toko + daftar belanja wajib diisi bebas
  //   (tanpa katalog/merchant yang dikarang); perkiraan harga barang
  //   wajib bila bayar pakai Saldo (ITEM 6, 11 Des 2026 — ditahan di
  //   muka), opsional bila Tunai. Harga barang dibayar pelanggan
  //   ke driver saat barang diterima (tunai, v1) untuk Tunai.
  const storeName = body.store_name != null ? String(body.store_name).trim() : null;
  const shoppingList = body.shopping_list != null ? String(body.shopping_list).trim() : null;
  const goodsEstimate = body.goods_estimate != null && body.goods_estimate !== ""
    ? Math.round(Number(body.goods_estimate))
    : null;
  if (goodsEstimate != null && (!Number.isFinite(goodsEstimate) || goodsEstimate < 0)) {
    return fail(serverErr(lang, "srv.order.goods_estimate_invalid"), 400, "INVALID_BODY");
  }
  // Jalur A #8: goods_estimate kolom int — di atas plafon aman
  // ditolak 400, bukan overflow 500 saat insert/tahan Saldo.
  if (goodsEstimate != null && !isSafeOrderTotalRupiah(goodsEstimate)) {
    return fail(serverErr(lang, "srv.order.total_too_large"), 400, "TOTAL_TOO_LARGE");
  }
  const packageWeightKg = body.package_weight_kg != null && body.package_weight_kg !== ""
    ? Number(body.package_weight_kg)
    : null;
  // numeric(6,2) di DB: maks 9.999,99 kg — di atas itu 400.
  if (packageWeightKg != null && (!Number.isFinite(packageWeightKg) || packageWeightKg <= 0 || packageWeightKg > 9999.99)) {
    return fail(serverErr(lang, "srv.order.weight_invalid"), 400, "INVALID_BODY");
  }
  // Batas jarak MAKSIMAL per layanan (DIPUTUSKAN Andrea 11 Des 2026
  // 04:26 WIB, demi keselamatan driver & penumpang — maxDistanceKm di
  // app/lib/services-public.js): T-Bike & T-Car 300 km, Delivere Motor/Mobil
  // 300 km, Delivere Hemat 15 km, T-Mart/T-Shop/T-Food 100 km.
  // Ditegakkan di sini (server) + kartu layanan nonaktif di klien.
  const svcDef = SERVICES.find((s) => s.id === serviceKey);
  if (svcDef?.maxDistanceKm != null && distanceKm > svcDef.maxDistanceKm) {
    return fail(
      serverErr(lang, "srv.order.distance_limit", { max: svcDef.maxDistanceKm }),
      400,
      "DISTANCE_LIMIT",
    );
  }
  if (serviceKey === "dhemat") {
    if (packageWeightKg == null) {
      return fail(serverErr(lang, "srv.order.dhemat_weight_required"), 400, "INVALID_BODY");
    }
    if (packageWeightKg > 5) {
      return fail(serverErr(lang, "srv.order.dhemat_weight_limit"), 400, "WEIGHT_LIMIT");
    }
  }
  if (serviceKey === "tmart" || serviceKey === "tshop") {
    if (!storeName) {
      return fail(serverErr(lang, "srv.order.store_name_required"), 400, "INVALID_BODY");
    }
    if (!shoppingList) {
      return fail(serverErr(lang, "srv.order.shopping_list_required"), 400, "INVALID_BODY");
    }
  }
  // Bayar barang di muka (ITEM 6, 11 Des 2026): T-Mart/T-Shop + Saldo
  // WAJIB mengisi perkiraan harga barang (min. Rp1.000) — perkiraan itu
  // ditahan dari Saldo bersama ongkir saat order dibuat
  // (chargeOrderAtBooking). Tunai tidak bisa menahan dana, jadi
  // perkiraan tetap opsional dan harga barang dibayar tunai ke driver
  // seperti sebelumnya (v1).
  const isShoppingService = serviceKey === "tmart" || serviceKey === "tshop";
  const goodsHold = isShoppingService && paymentMethod === "Saldo" ? goodsEstimate ?? 0 : 0;
  if (isShoppingService && paymentMethod === "Saldo") {
    if (goodsEstimate == null) {
      return fail(serverErr(lang, "srv.order.goods_estimate_required"), 400, "INVALID_BODY");
    }
    if (goodsEstimate < 1000) {
      return fail(serverErr(lang, "srv.order.goods_estimate_min", { min: "1.000" }), 400, "INVALID_BODY");
    }
  }
  // T-Food (MVP, ITEM 3): merchant + item wajib; harga TIDAK dipercaya
  // dari klien — divalidasi ke DB di bawah (setelah calculateFare).
  const rawFoodOrder = body.food_order ?? null;
  let foodOrder = null;
  if (isFood) {
    if (!rawFoodOrder || typeof rawFoodOrder !== "object") {
      return fail(serverErr(lang, "srv.food.order_merchant_required"), 400, "INVALID_BODY");
    }
    const merchantId = String(rawFoodOrder.merchant_id ?? "").trim();
    if (!merchantId) {
      return fail(serverErr(lang, "srv.food.order_merchant_required"), 400, "INVALID_BODY");
    }
    // Jalur A #8: gabung duplikat menu + batas item/qty di
    // normalizeFoodItems (maks 50 menu, 99/menu, 500 total).
    const normalized = normalizeFoodItems(rawFoodOrder.items);
    if (!normalized.ok) {
      if (normalized.reason === "ITEMS_REQUIRED") {
        return fail(serverErr(lang, "srv.food.order_items_required"), 400, "INVALID_BODY");
      }
      if (normalized.reason === "TOO_MANY_ITEMS") {
        return fail(
          serverErr(lang, "srv.food.order_items_too_many", { max: MAX_FOOD_DISTINCT_ITEMS }),
          400,
          "TOO_MANY_ITEMS",
        );
      }
      if (normalized.reason === "QTY_TOO_LARGE") {
        return fail(
          serverErr(lang, "srv.food.order_qty_too_large", {
            maxPerItem: MAX_FOOD_QTY_PER_ITEM,
            maxTotal: MAX_FOOD_TOTAL_QTY,
          }),
          400,
          "QTY_TOO_LARGE",
        );
      }
      return fail(serverErr(lang, "srv.food.order_item_invalid"), 400, "INVALID_BODY");
    }
    const items = normalized.items;
    // Catatan untuk warung (opsional, Batch C): trim, maks 200
    // karakter — lebih dari itu ditolak (bukan dipotong diam-diam,
    // catatan alergi tidak boleh terpotong tanpa pelanggan tahu).
    let foodNote = null;
    if (rawFoodOrder.note != null && String(rawFoodOrder.note).trim() !== "") {
      foodNote = String(rawFoodOrder.note).trim();
      if (foodNote.length > 200) {
        return fail(serverErr(lang, "srv.food.note_too_long"), 400, "INVALID_BODY");
      }
    }
    // Promo warung yang dilihat pelanggan di wizard (Batch F Fase
    // 2): wizard menerapkan otomatis promo terbaik yang memenuhi
    // min dan mengirim id + diskon pratinjaunya. Keduanya TIDAK
    // dipercaya sebagai angka — server menghitung ulang dari DB
    // dan menolak 409 PROMO_UNAVAILABLE bila promo sudah tidak
    // berlaku atau diskonnya berubah (harga tidak berubah
    // diam-diam). Tanpa merchant_promo_id = tanpa promo warung.
    const merchantPromoId =
      rawFoodOrder.merchant_promo_id != null &&
      String(rawFoodOrder.merchant_promo_id).trim() !== ""
        ? String(rawFoodOrder.merchant_promo_id).trim()
        : null;
    const merchantPromoDiscountExpected =
      rawFoodOrder.merchant_promo_discount != null &&
      rawFoodOrder.merchant_promo_discount !== ""
        ? Math.round(Number(rawFoodOrder.merchant_promo_discount))
        : null;
    if (
      merchantPromoDiscountExpected != null &&
      (!Number.isFinite(merchantPromoDiscountExpected) ||
        merchantPromoDiscountExpected < 0)
    ) {
      return fail(serverErr(lang, "srv.food.merchant_promo_unavailable"), 409, "PROMO_UNAVAILABLE");
    }
    foodOrder = {
      merchant_id: merchantId,
      items,
      note: foodNote,
      merchant_promo_id: merchantPromoId,
      merchant_promo_discount: merchantPromoDiscountExpected,
    };
  }
  // duration_min kolom int: NaN/raksasa sebelumnya bisa jadi 500
  // saat insert — sekarang 400 jelas (Jalur A #8).
  let durationMin = null;
  if (body.duration_min != null && body.duration_min !== "") {
    const parsedDuration = Math.round(Number(body.duration_min));
    if (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > MAX_ORDER_DURATION_MIN) {
      return fail(serverErr(lang, "srv.order.duration_invalid"), 400, "INVALID_BODY");
    }
    durationMin = parsedDuration;
  }

  // Order untuk orang lain (guest) + order terjadwal (alur bertahap gaya
  // Uber, 10 Des 2026). Guest: nama & nomor HP harus berpasangan; nomor
  // minimal 9 digit angka setelah dibersihkan dari spasi/tanda.
  // scheduled_at: bila ada harus tanggal valid, di masa depan, maks 30
  // hari ke depan. Batasan layanan yang sudah ada (dhemat, tmart/tshop,
  // T-Food) tetap berlaku apa adanya — termasuk untuk order terjadwal.
  const guestName = body.guest_name != null ? String(body.guest_name).trim() : null;
  const guestPhone = body.guest_phone != null ? String(body.guest_phone).trim() : null;
  const guestNameSet = Boolean(guestName);
  const guestPhoneSet = Boolean(guestPhone);
  if (guestNameSet !== guestPhoneSet) {
    return fail(serverErr(lang, "srv.order.guest_pair"), 400, "INVALID_BODY");
  }
  if (guestPhoneSet && guestPhone.replace(/\D/g, "").length < 9) {
    return fail(serverErr(lang, "srv.order.guest_phone"), 400, "INVALID_BODY");
  }
  let scheduledAt = null;
  if (body.scheduled_at != null && String(body.scheduled_at).trim() !== "") {
    const parsed = new Date(String(body.scheduled_at).trim());
    if (Number.isNaN(parsed.getTime())) {
      return fail(serverErr(lang, "srv.order.scheduled_invalid"), 400, "INVALID_BODY");
    }
    const nowMs = Date.now();
    if (parsed.getTime() <= nowMs) {
      return fail(serverErr(lang, "srv.order.scheduled_past"), 400, "INVALID_BODY");
    }
    if (parsed.getTime() > nowMs + 30 * 24 * 60 * 60 * 1000) {
      return fail(serverErr(lang, "srv.order.scheduled_too_far"), 400, "INVALID_BODY");
    }
    scheduledAt = parsed.toISOString();
  }
  // Order terjadwal dibuat berstatus SCHEDULED (belum dicarikan driver);
  // order biasa tetap SEARCHING seperti sebelumnya.
  const initialStatus = scheduledAt ? "SCHEDULED" : "SEARCHING";

  const fare = await calculateFare(serviceKey, distanceKm);
  if (!fare) return fail(serverErr(lang, "srv.order.no_tariff"), 400, "NO_TARIFF");

  // Validasi T-Food ke DB (Batch B: merchant harus tampil ke
  // pelanggan + buka efektif, menu aktif + tersedia, harga resmi)
  // + hitung total makanan. Dilakukan SETELAH calculateFare supaya
  // NO_TARIFF tetap didahulukan bila tarif belum aktif. Order
  // terjadwal dinilai pada jam terjadwalnya (warung yang sekarang
  // tutup tapi buka pada jam itu boleh dipesan terjadwal).
  // foodTotal = total makanan DIBAYAR pelanggan SESUDAH diskon
  // warung (dasar komisi + bagian total_fare). Sebelum diskon +
  // diskonnya disimpan terpisah di snapshot (migrasi 040).
  let foodTotal = 0;
  let foodTotalBeforeDiscount = 0;
  let merchantDiscount = 0;
  let merchantPromo = null;
  let merchantOwnerUserId = null;
  // Snapshot uang merchant (Batch D): persen komisi merchant saat order
  // dibuat + komisi/bersih dari total makanan. Null untuk non-food.
  let merchantMoney = null;
  if (isFood) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        foodOrder.merchant_id,
      )
    ) {
      return fail(serverErr(lang, "srv.food.order_merchant_inactive"), 400, "INVALID_BODY");
    }
    const { rows: mRows } = await query(
      `SELECT id, nama, alamat, latitude, longitude, owner_user_id,
              status, aktif, is_open, foto_url,
              jam_operasional, tutup_sementara_sampai, commission_percent
         FROM tinulung_food_merchants WHERE id = $1`,
      [foodOrder.merchant_id],
    );
    const merchant = mRows[0];
    if (!merchant || merchant.aktif !== true || merchant.status !== "APPROVED") {
      return fail(serverErr(lang, "srv.food.order_merchant_inactive"), 400, "INVALID_BODY");
    }
    // Semua menu merchant: untuk checklist menu berfoto (syarat
    // tampil) sekaligus harga resmi item yang dipesan.
    const { rows: menuRows } = await query(
      `SELECT id, nama, harga, kategori, aktif, tersedia, foto_url
         FROM tinulung_food_menus WHERE merchant_id = $1`,
      [foodOrder.merchant_id],
    );
    const nilaiPada = scheduledAt ? new Date(scheduledAt) : new Date();
    // tampilKePelanggan kini termasuk checklist koordinat:
    // warung tanpa titik lokasi tidak bisa dipesan (Jalur A #2).
    if (!tampilKePelanggan(merchant, menuRows, nilaiPada) || !merchantHasValidCoords(merchant)) {
      return fail(serverErr(lang, "srv.food.merchant_closed"), 400, "MERCHANT_CLOSED");
    }
    // Jalur A #2: pickup DIPAKSA titik + alamat merchant dari DB,
    // apa pun yang dikirim klien. Jarak klaim lalu dicek ulang
    // terhadap garis lurus merchant -> tujuan, jadi ongkir tidak
    // bisa dimurahkan dengan titik jemput karangan dekat tujuan.
    pickupLat = Number(merchant.latitude);
    pickupLng = Number(merchant.longitude);
    pickupAddress = String(merchant.alamat ?? "").trim() || merchant.nama;
    const foodStraightKm = straightLineKm([
      { lat: pickupLat, lng: pickupLng },
      { lat: destLat, lng: destLng },
    ]);
    if (!checkDistanceClaim(distanceKm, foodStraightKm).ok) {
      return fail(
        serverErr(lang, "srv.order.distance_unreasonable"),
        400,
        "DISTANCE_UNREASONABLE",
      );
    }
    const byId = new Map(menuRows.map((m) => [m.id, m]));
    const pricedItems = [];
    for (const it of foodOrder.items) {
      const menu = byId.get(it.menu_id);
      if (!menu || menu.aktif !== true) {
        return fail(serverErr(lang, "srv.food.order_item_invalid"), 400, "INVALID_BODY");
      }
      if (menu.tersedia === false) {
        return fail(serverErr(lang, "srv.food.menu_unavailable"), 400, "MENU_UNAVAILABLE");
      }
      const harga = Number(menu.harga);
      if (!Number.isSafeInteger(harga) || harga < 0) {
        return fail(serverErr(lang, "srv.food.order_item_invalid"), 400, "INVALID_BODY");
      }
      pricedItems.push({
        menu_id: menu.id,
        nama: menu.nama,
        kategori: menu.kategori,
        harga,
        qty: it.qty,
        subtotal: harga * it.qty,
      });
    }
    foodTotalBeforeDiscount = pricedItems.reduce((s, it) => s + it.subtotal, 0);
    // Jalur A #8: total makanan kolom int — plafon aman 400.
    if (!isSafeOrderTotalRupiah(foodTotalBeforeDiscount)) {
      return fail(serverErr(lang, "srv.order.total_too_large"), 400, "TOTAL_TOO_LARGE");
    }
    merchantOwnerUserId = merchant.owner_user_id ?? null;
    // Promo warung (Batch F Fase 2): nilai promo yang diharapkan
    // pelanggan terhadap DB SAAT INI. Harus milik warung ini, sedang
    // berlaku (aktif + periode + kuota), memenuhi min belanja, dan
    // diskon hitungan server sama dengan pratinjau wizard. Gagal
    // salah satu -> 409 PROMO_UNAVAILABLE, order tidak dibuat
    // (pelanggan memuat ulang + memesan lagi dengan harga terlihat).
    // Klaim kuota atomiknya di dalam transaksi insert di bawah;
    // pra-cek ini hanya pesan cepat + snapshot awal. Order
    // terjadwal dinilai + kuotanya diklaim saat order DIBUAT (harga
    // terkunci seperti tarif), bukan pada jam terjadwalnya.
    if (foodOrder.merchant_promo_id) {
      const promoRow = await getMerchantPromoById(
        query,
        foodOrder.merchant_promo_id,
      );
      const discount = promoRow
        ? merchantPromoDiscount(promoRow, foodTotalBeforeDiscount)
        : 0;
      if (
        !promoRow ||
        String(promoRow.merchant_id) !== String(merchant.id) ||
        !isMerchantPromoLive(promoRow) ||
        discount <= 0 ||
        (foodOrder.merchant_promo_discount != null &&
          foodOrder.merchant_promo_discount !== discount)
      ) {
        return fail(
          serverErr(lang, "srv.food.merchant_promo_unavailable"),
          409,
          "PROMO_UNAVAILABLE",
        );
      }
      merchantPromo = promoRow;
      merchantDiscount = discount;
    }
    foodTotal = foodTotalBeforeDiscount - merchantDiscount;
    // Komisi merchant (Batch D + promo Fase 2): persen dari baris
    // merchant SAAT INI (bawaan 10), komisi = round(total makanan
    // SESUDAH diskon warung x persen), bersih = sesudah diskon -
    // komisi. Voucher ongkir tidak mengubah dasar ini.
    // Disimpan di kolom orders merchant_* (migrasi 037) + di
    // fare_snapshot.food_order untuk audit; TIDAK ditampilkan ke
    // pelanggan (serializeOrder hanya mengirim nama/items/total/note).
    merchantMoney = merchantMoneySnapshot({
      foodTotal,
      commissionPercent: merchant.commission_percent,
    });
    foodOrder = {
      merchant_id: mRows[0].id,
      merchant_nama: mRows[0].nama,
      items: pricedItems,
      // total = DIBAYAR pelanggan sesudah diskon warung (arti lama
      // dipertahankan); sebelum diskon + promo snapshot di bawah.
      total: foodTotal,
      total_before_discount: foodTotalBeforeDiscount,
      merchant_promo: merchantPromoSnapshot(merchantPromo, merchantDiscount),
      note: foodOrder.note ?? null,
      commission_percent: merchantMoney.commissionPercent,
      commission_amount: merchantMoney.commissionAmount,
      net_amount: merchantMoney.netAmount,
    };
  }

  // Voucher (opsional, promo_id dari wizard): server menghitung ulang
  // potongan dari tarif DB + menegakkan S&K (layanan berlaku,
  // pengguna baru, batas pemakaian) — angka dari klien TIDAK PERNAH
  // dipercaya. Bila tidak layak -> order DITOLAK (409/503), tidak
  // dibuat. Bila layak -> total_fare = max(tarif - diskon, 0) + biaya
  // jasa aplikasi (APP_FEE, Rp2.000 flat — keputusan Andrea 11 Des
  // 2026), info voucher disimpan di fare_snapshot.promo, pemakaian
  // dicatat di tinulung_promo_redemptions DALAM transaksi yang sama
  // dengan pembuatan order (idempotent per order_id). Minimal order
  // voucher dinilai dari tarif perjalanan (fare.total), BUKAN dari
  // total termasuk biaya jasa.
  // Bagi hasil driver 95% / Bakulanku 5% dihitung dari TARIF PENUH
  // sebelum diskon voucher (Andrea 11 Des 2026 11:33 WIB) — Tinulung
  // menanggung 100% potongan voucher (sementara). Biaya jasa 100%
  // milik Tinulung, driver tidak mendapat bagian dari biaya ini.
  // Bayar di awal (Andrea 11 Des 2026 12:52 WIB): order Saldo dipotong
  // saat dibuat (chargeOrderAtBooking) dan dibagi otomatis saat
  // COMPLETED (settleOrderPayment) — rumus yang sama via
  // splitDriverShare di app/lib/tinulung-fare.js; lihat
  // app/lib/tinulung-promos.js.
  const promoId = body.promo_id != null ? String(body.promo_id).trim() : "";
  const promo = promoId ? findPromo(promoId) : null;
  let promoApplied = null;
  if (promoId) {
    if (!promo) {
      return fail(serverErr(lang, "srv.promo.unknown"), 400, "INVALID_PROMO");
    }
    // Pra-cek di luar transaksi (pesan cepat bila tidak layak).
    // Di dalam transaksi dicek ULANG setelah kunci baris user, supaya
    // dua order bersamaan tidak bisa memakai voucher yang sama.
    const pre = await validatePromoForUser(query, {
      userId: customer.id,
      promoId,
      serviceKey,
      totalFare: fare.total,
    });
    if (!pre.ok) return fail(promoErrorMessage(lang, promo, fare.total, pre.code) ?? pre.error, pre.status, pre.code);
    promoApplied = {
      id: pre.promo.id,
      title: pre.promo.title,
      discount_amount: pre.discount,
      total_after_discount: pre.totalAfter,
    };
  }
  const snapshot = {
    ...fare.snapshot,
    // Biaya jasa aplikasi (Rp2.000 flat, keputusan Andrea 11 Des 2026)
    // — bagian dari total_fare, 100% milik Tinulung.
    app_fee: APP_FEE,
    // T-Food: detail pesanan (merchant + menu + jumlah + harga resmi
    // + catatan pelanggan). Dipakai driver/admin/pelanggan/merchant
    // melihat isi pesanan; TIDAK ada kolom items di tinulung_orders.
    // KOMISI MERCHANT = 10% dari harga makanan (keputusan Andrea
    // 11 Des 2026, commission_percent per merchant) — snapshot uangnya
    // (commission_percent/commission_amount/net_amount) ikut di
    // food_order + kolom orders merchant_* (Batch D, migrasi 037);
    // potongannya diterapkan saat COMPLETED oleh settleOrderPayment.
    // food_order.total = yang dibayar pelanggan untuk makanan
    // SESUDAH diskon warung (promo Fase 2 di food_order.
    // merchant_promo + total_before_discount); komisi/bersih tidak
    // pernah dikirim ke pelanggan.
    food_order: foodOrder,
    promo: promoApplied
      ? {
          id: promoApplied.id,
          title: promoApplied.title,
          discount_amount: promoApplied.discount_amount,
          total_before_discount: fare.total,
        }
      : null,
  };
  const totalFare = (promoApplied ? promoApplied.total_after_discount : fare.total) + APP_FEE + foodTotal;
  // Snapshot uang final (audit kritis 13): persen komisi, bagian
  // driver, potongan Tunai dibekukan saat order dibuat.
  {
    const commissionPct = await getCommissionPercent(serviceKey);
    const due = commissionDueForOrder(
      { total_fare: totalFare, fare_snapshot: snapshot, merchant_id: isFood ? foodOrder.merchant_id : null,
        merchant_food_total: merchantMoney ? merchantMoney.foodTotal : null,
        merchant_commission_percent: merchantMoney ? merchantMoney.commissionPercent : null,
        merchant_commission_amount: merchantMoney ? merchantMoney.commissionAmount : null,
        merchant_net_amount: merchantMoney ? merchantMoney.netAmount : null },
      { commissionPct, appFee: APP_FEE },
    );
    snapshot.money = {
      commission_percent: commissionPct,
      driver_share: due.driverShare,
      commission_due: due.amount,
      ride_commission: due.rideCommission,
      merchant_commission: due.merchantCommission,
      merchant_net: due.merchantNet,
      merchant_id: due.merchantId,
      app_fee: APP_FEE,
      is_food: due.isFood,
    };
  }
  // Jalur A #8: total_fare kolom int — tarif karangan/raksasa
  // ditolak 400 sebelum insert, bukan overflow 500.
  if (!Number.isFinite(totalFare) || totalFare < 0 || totalFare > MAX_ORDER_TOTAL_RUPIAH) {
    return fail(serverErr(lang, "srv.order.total_too_large"), 400, "TOTAL_TOO_LARGE");
  }

  // Sisip order di dalam transaksi insert (Jalur A #14).
  // q = (text, params) => hasil query klien transaksi.
  const insertOrder = async (q) => {
    const { rows } = await q(
      `INSERT INTO tinulung_orders
         (customer_id, customer_name, customer_phone, service_type, variant,
          pickup_address, pickup_lat, pickup_lng,
          destination_address, destination_lat, destination_lng,
          distance_km, duration_min, fare_snapshot, total_fare,
          payment_method, status, version,
          store_name, shopping_list, goods_estimate, package_weight_kg,
          guest_name, guest_phone, scheduled_at, stops,
          merchant_id, merchant_status, merchant_respond_deadline,
          merchant_food_total, merchant_commission_percent,
          merchant_commission_amount, merchant_net_amount,
          merchant_promo_id, merchant_discount_amount,
          merchant_food_total_before_discount, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,1,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36)
       RETURNING *`,
      [
        customer.id,
        customer.name ?? body.customer_name ?? null,
        customer.phone ?? body.customer_phone ?? null,
        // Tier Hemat turunan (motor_hemat/car_hemat) tidak punya
        // baris FALLBACK_TARIFFS — labelnya dari DERIVED_TARIFFS.
        (FALLBACK_TARIFFS[serviceKey] ?? DERIVED_TARIFFS[serviceKey]).service_type,
        (FALLBACK_TARIFFS[serviceKey] ?? DERIVED_TARIFFS[serviceKey]).variant,
        pickupAddress,
        pickupLat,
        pickupLng,
        body.destination_address,
        destLat,
        destLng,
        distanceKm,
        durationMin,
        JSON.stringify(snapshot),
        totalFare,
        paymentMethod,
        initialStatus,
        storeName,
        shoppingList,
        goodsEstimate,
        packageWeightKg,
        guestNameSet ? guestName : null,
        guestPhoneSet ? guestPhone : null,
        scheduledAt,
        JSON.stringify(stops),
        // Batch C: order T-Food menunggu persetujuan warung dulu
        // (PENDING, deadline langsung +5 mnt / terjadwal
        // scheduled_at +5 mnt); non-food ketiganya NULL.
        isFood ? foodOrder.merchant_id : null,
        isFood ? "PENDING" : null,
        isFood
          ? merchantRespondDeadline({ scheduledAt }).toISOString()
          : null,
        // Batch D: snapshot uang merchant (NULL non-food). Butuh
        // migrasi 037 terpasang sebelum kode ini deploy.
        merchantMoney ? merchantMoney.foodTotal : null,
        merchantMoney ? merchantMoney.commissionPercent : null,
        merchantMoney ? merchantMoney.commissionAmount : null,
        merchantMoney ? merchantMoney.netAmount : null,
        // Batch F Fase 2 (migrasi 040): promo warung + diskon +
        // total sebelum diskon. Order T-Food tanpa promo: promo
        // NULL, diskon 0, sebelum = total dibayar. Non-food NULL.
        merchantPromo ? merchantPromo.id : null,
        isFood ? merchantDiscount : null,
        isFood ? foodTotalBeforeDiscount : null,
        // Paket B #4 (migrasi 042): kunci idempotency niat ini,
        // NULL untuk klien lama tanpa kunci.
        idempotencyKey,
      ],
    );
    return rows[0];
  };

  // Jalur A #14: insert SELALU dalam satu transaksi (sebelumnya
  // order Tunai tanpa promo disisip lewat pool tanpa transaksi,
  // jadi validasi food di atas bisa basi sebelum insert).
  // Urutan kunci: baris user -> merchant -> menu -> promo ->
  // ledger, konsisten di semua order pelanggan ini.
  const codedError = (message, status, code) => {
    const err = new Error(message);
    err.status = status;
    err.code = code;
    return err;
  };
  // Baca ulang merchant + menu di transaksi insert (FOR UPDATE):
  // harga/status/buka/koordinat/komisi yang berubah sejak
  // pra-cek menghentikan order dengan pesan jelas — harga tidak
  // berubah diam-diam, warung yang baru tutup tidak menerima
  // order, pickup tetap titik merchant terbaru yang sama.
  const revalidateFoodInTx = async (q) => {
    const { rows: mRows } = await q(
      `SELECT id, nama, alamat, latitude, longitude, owner_user_id,
              status, aktif, is_open, foto_url,
              jam_operasional, tutup_sementara_sampai, commission_percent
         FROM tinulung_food_merchants WHERE id = $1 FOR UPDATE`,
      [foodOrder.merchant_id],
    );
    const merchant = mRows[0];
    if (!merchant || merchant.aktif !== true || merchant.status !== "APPROVED") {
      throw codedError(
        serverErr(lang, "srv.food.order_merchant_inactive"),
        400,
        "INVALID_BODY",
      );
    }
    const { rows: menuRows } = await q(
      `SELECT id, nama, harga, kategori, aktif, tersedia, foto_url
         FROM tinulung_food_menus WHERE merchant_id = $1
         ORDER BY id FOR UPDATE`,
      [foodOrder.merchant_id],
    );
    const nilaiPada = scheduledAt ? new Date(scheduledAt) : new Date();
    if (!tampilKePelanggan(merchant, menuRows, nilaiPada) || !merchantHasValidCoords(merchant)) {
      throw codedError(serverErr(lang, "srv.food.merchant_closed"), 400, "MERCHANT_CLOSED");
    }
    const txPickupAddress =
      String(merchant.alamat ?? "").trim() || merchant.nama;
    if (
      Number(merchant.latitude) !== pickupLat ||
      Number(merchant.longitude) !== pickupLng ||
      txPickupAddress !== pickupAddress
    ) {
      throw codedError(serverErr(lang, "srv.order.changed_retry"), 409, "ORDER_CHANGED");
    }
    const byId = new Map(menuRows.map((m) => [m.id, m]));
    let txTotalBefore = 0;
    for (const it of foodOrder.items) {
      const menu = byId.get(it.menu_id);
      if (!menu || menu.aktif !== true) {
        throw codedError(serverErr(lang, "srv.food.order_item_invalid"), 400, "INVALID_BODY");
      }
      if (menu.tersedia === false) {
        throw codedError(serverErr(lang, "srv.food.menu_unavailable"), 400, "MENU_UNAVAILABLE");
      }
      const harga = Number(menu.harga);
      if (!Number.isSafeInteger(harga) || harga < 0 || harga !== it.harga) {
        throw codedError(serverErr(lang, "srv.food.order_price_mismatch"), 409, "PRICE_CHANGED");
      }
      txTotalBefore += harga * it.qty;
    }
    if (txTotalBefore !== foodTotalBeforeDiscount) {
      throw codedError(serverErr(lang, "srv.food.order_price_mismatch"), 409, "PRICE_CHANGED");
    }
    const txMoney = merchantMoneySnapshot({
      foodTotal,
      commissionPercent: merchant.commission_percent,
    });
    if (
      !merchantMoney ||
      txMoney.commissionPercent !== merchantMoney.commissionPercent ||
      txMoney.commissionAmount !== merchantMoney.commissionAmount ||
      txMoney.netAmount !== merchantMoney.netAmount
    ) {
      throw codedError(serverErr(lang, "srv.order.changed_retry"), 409, "ORDER_CHANGED");
    }
    merchantOwnerUserId = merchant.owner_user_id ?? null;
  };

  try {
    const needsCharge = paymentMethod === "Saldo";
    // Satu transaksi untuk kombinasi apa pun dari: batas spam +
    // revalidasi T-Food, voucher ongkir (cek ulang + catat
    // pemakaian), Saldo (potong di awal), dan promo warung
    // (klaim kuota atomik). Gagal di mana pun -> rollback: order
    // tidak dibuat, kuota/voucher tidak terpakai, saldo tidak
    // terpotong.
    const txResult = await withTransaction(async (client) => {
      const q = (text, params) => client.query(text, params);
      let finalVoucherDiscount = null;
      // Kunci baris user selalu: menyerialkan pembuatan order
      // pelanggan ini, jadi cek spam + idempotency di bawah
      // tidak bisa dibalap dua POST bersamaan.
      await client.query("SELECT id FROM tinulung_users WHERE id = $1 FOR UPDATE", [customer.id]);
      if (idempotencyKey) {
        const { rows: replayRows } = await q(
          `SELECT * FROM tinulung_orders
            WHERE customer_id = $1 AND idempotency_key = $2
              AND status <> 'CANCELLED'
            ORDER BY created_at DESC LIMIT 1`,
          [customer.id, idempotencyKey],
        );
        if (replayRows[0]) return { order: replayRows[0], replay: true };
      }
      // Jalur A #8: batas order aktif + laju pembuatan, dihitung
      // dari order pelanggan sendiri di transaksi yang sama.
      const { rows: spamRows } = await q(
        `SELECT
           COUNT(*) FILTER (WHERE status = ANY($2))::int AS active_count,
           COUNT(*) FILTER (
             WHERE created_at > now() - ($3 || ' minutes')::interval
           )::int AS recent_count
         FROM tinulung_orders WHERE customer_id = $1`,
        [customer.id, ACTIVE_ORDER_STATUSES, String(ORDER_RATE_LIMIT_WINDOW_MINUTES)],
      );
      const spam = checkOrderSpam({
        activeCount: spamRows[0]?.active_count,
        recentCount: spamRows[0]?.recent_count,
      });
      if (!spam.ok && spam.reason === "ACTIVE_LIMIT") {
        throw codedError(
          serverErr(lang, "srv.order.active_limit", {
            max: MAX_ACTIVE_ORDERS_PER_CUSTOMER,
          }),
          409,
          "ORDER_ACTIVE_LIMIT",
        );
      }
      if (!spam.ok) {
        throw codedError(
          serverErr(lang, "srv.order.rate_limited"),
          429,
          "ORDER_RATE_LIMITED",
        );
      }
      if (isFood) await revalidateFoodInTx(q);
      if (promoApplied) {
        const recheck = await validatePromoForUser(q, {
          userId: customer.id,
          promoId,
          serviceKey,
          totalFare: fare.total,
        });
        if (!recheck.ok) {
          const err = new Error(recheck.error);
          err.code = recheck.code;
          err.status = recheck.status;
          throw err;
        }
        // Diskon voucher deterministik dari (voucher, tarif) —
        // yang dicek ulang hanya kelayakannya, bukan angkanya.
        finalVoucherDiscount = calculateDiscount(recheck.promo, fare.total).discount;
      }
      if (merchantPromo) {
        // Klaim kuota atomik + syarat final dari baris terbaru:
        // promo dinonaktifkan/kedaluwarsa/kuota habis sejak
        // pra-cek, atau syaratnya berubah sampai diskonnya beda
        // dari pratinjau pelanggan -> 409, rollback (kuota yang
        // sempat naik ikut batal).
        const claimed = await claimMerchantPromoQuota(q, merchantPromo.id);
        const claimedDiscount = claimed
          ? merchantPromoDiscount(claimed, foodTotalBeforeDiscount)
          : 0;
        if (
          !claimed ||
          String(claimed.merchant_id) !== String(foodOrder.merchant_id) ||
          claimedDiscount !== merchantDiscount
        ) {
          const err = new Error(
            serverErr(lang, "srv.food.merchant_promo_unavailable"),
          );
          err.code = "PROMO_UNAVAILABLE";
          err.status = 409;
          throw err;
        }
      }
      const inserted = await insertOrder(q);
      if (promoApplied) {
        await recordPromoRedemption(client, {
          userId: customer.id,
          promoId,
          orderId: inserted.id,
          discountAmount: finalVoucherDiscount,
        });
      }
      if (needsCharge) await chargeOrderAtBooking(client, inserted, customer.id, totalFare, goodsHold);
      return { order: inserted, replay: false };
    });
    const order = txResult.order;
    if (txResult.replay) {
      return ok({ order: serializeOrder(order), idempotent_replay: true }, 200);
    }
    await writeStateLog(query, {
      order_id: order.id,
      from_status: null,
      to_status: initialStatus,
      actor_id: customer.id,
      actor_role: "CUSTOMER",
      note: scheduledAt
        ? "Order terjadwal dibuat."
        : promoApplied
          ? `Order dibuat (voucher ${promoApplied.title}, diskon Rp${promoApplied.discount_amount.toLocaleString("id-ID")}).`
          : "Order dibuat.",
    }).catch(() => {});
    // Batch C+F: kabari pemilik + staf aktif warung ada order masuk
    // (best-effort, di luar transaksi — push gagal tidak
    // menggagalkan order). Order terjadwal juga dikirim sekarang,
    // isinya menyebut jadwal + kapan jendela respons dibuka.
    // Merchant buatan admin tanpa akun portal (owner_user_id NULL)
    // tetap bisa punya staf penerima push.
    if (isFood && (merchantOwnerUserId || order.merchant_id)) {
      await notifyMerchantNewOrder({
        ownerUserId: merchantOwnerUserId,
        merchantId: order.merchant_id ?? null,
        order,
      }).catch(() => {});
    }
    await recordDeviceSignal({ userId: customer.id, orderId: order.id, ...normalizeDeviceSignals(body), ip: clientIp(request), context: "order" }).catch(() => {});
    // Respons TANPA info driver/pendapatan (driver belum ditugaskan).
    return ok({ order: serializeOrder(order), idempotent_replay: false }, 201);
  } catch (err) {
    // Balapan idempotency (Paket B #4): dua POST kunci sama
    // bersamaan — yang kalah kena unik 042, transaksinya rollback
    // (potongan Saldo/voucher/kuota ikut batal, tidak dobel), lalu
    // order pemenang dikembalikan apa adanya. Pelanggaran unik
    // lain tetap error biasa.
    if (
      idempotencyKey &&
      err &&
      err.code === "23505" &&
      String(err.constraint ?? "").includes("idempotency")
    ) {
      try {
        const existing = await findIdempotentOrder();
        if (existing) {
          return ok(
            { order: serializeOrder(existing), idempotent_replay: true },
            200,
          );
        }
      } catch {
        // Jatuh ke dbErrorResponse di bawah.
      }
      return fail(serverErr(lang, "srv.order.changed_retry"), 409, "VERSION_CONFLICT");
    }
    if (err && err.code === "INSUFFICIENT_BALANCE") {
      return fail(
        serverErr(lang, "srv.wallet.pay_insufficient", {
          balance: (Number(err.balance) || 0).toLocaleString("id-ID"),
          total: (Number(err.total) || 0).toLocaleString("id-ID"),
        }),
        402,
        "INSUFFICIENT_BALANCE",
      );
    }
    if (err && err.code === "PROMO_UNAVAILABLE") {
      return fail(err.message, 409, "PROMO_UNAVAILABLE");
    }
    if (
      err &&
      (err.code === "PROMO_NOT_ELIGIBLE" ||
        err.code === "PROMO_NOT_AVAILABLE" ||
        err.code === "INVALID_PROMO")
    ) {
      return fail(
        promoErrorMessage(lang, promo, fare.total, err.code) ?? err.message,
        err.status || 409,
        err.code,
      );
    }
    // Error berkode dari transaksi insert (spam, revalidasi
    // T-Food Jalur A #8/#14): status + pesan jujur apa adanya.
    if (
      err &&
      err.status &&
      [
        "ORDER_ACTIVE_LIMIT",
        "ORDER_RATE_LIMITED",
        "MERCHANT_CLOSED",
        "MENU_UNAVAILABLE",
        "PRICE_CHANGED",
        "ORDER_CHANGED",
        "INVALID_BODY",
      ].includes(err.code)
    ) {
      return fail(err.message, err.status, err.code);
    }
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { customer } = auth;
  const params = new URL(request.url).searchParams;
  const customerId = params.get("customer_id");
  if (customerId && customerId !== customer.id && !await isAdmin(request)) {
    return fail(serverErr(lang, "srv.order.forbidden_own"), 403, "FORBIDDEN");
  }
  const { page, limit, offset } = pagination(params);
  const status = params.get("status");
  const where = ["customer_id = $1"];
  const values = [customer.id];
  if (status) {
    values.push(status);
    where.push(`status = $${values.length}`);
  }
  try {
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_orders WHERE ${where.join(" AND ")}`,
      values,
    );
    const { rows } = await query(
      `SELECT * FROM tinulung_orders
        WHERE ${where.join(" AND ")}
        ORDER BY created_at DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );
    return ok({
      orders: rows.map((r) => serializeOrder(r)),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
