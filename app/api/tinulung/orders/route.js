// POST /api/tinulung/orders — buat order (pelanggan).
// GET  /api/tinulung/orders?customer_id=&status=&page=&limit= — daftar order
//      milik pelanggan (anti-IDOR: customer_id harus sama dengan id sesi).
import {
  ok,
  fail,
  readJson,
  pagination,
  pageMeta,
  serializeOrder,
  writeStateLog,
  dbErrorResponse,
  isValidLatLng,
} from "../../../lib/tinulung-helpers.js";
import { requireCustomer, isAdmin } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";
import { resolveServiceKey, calculateFare, FALLBACK_TARIFFS } from "../../../lib/tinulung-fare.js";

const PAYMENT_METHODS = ["Tunai", "QRIS", "Saldo"];

export async function POST(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { customer } = auth;
  const body = await readJson(request);

  const serviceKey = resolveServiceKey(body.service_type, body.variant);
  if (!serviceKey) {
    return fail(
      "service_type/variant tidak dikenal atau belum punya tarif (T-Food masih Segera).",
      400,
      "INVALID_SERVICE",
    );
  }
  const paymentMethod = String(body.payment_method ?? "").trim();
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    return fail(`payment_method harus salah satu: ${PAYMENT_METHODS.join(", ")}.`, 400, "INVALID_PAYMENT");
  }
  const pickupLat = Number(body.pickup_lat);
  const pickupLng = Number(body.pickup_lng);
  const destLat = Number(body.destination_lat);
  const destLng = Number(body.destination_lng);
  if (!isValidLatLng(pickupLat, pickupLng) || !isValidLatLng(destLat, destLng)) {
    return fail("pickup_lat/lng dan destination_lat/lng wajib angka koordinat valid.", 400, "INVALID_LOCATION");
  }
  if (!body.pickup_address || !body.destination_address) {
    return fail("pickup_address dan destination_address wajib diisi.", 400, "INVALID_ADDRESS");
  }
  const distanceKm = Number(body.distance_km);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return fail("distance_km wajib angka > 0 (dihitung OSRM di klien).", 400, "INVALID_DISTANCE");
  }
  // Batas layanan baru (DIPUTUSKAN 10 Des 2026):
  // - T-Delivere Hemat (Same Day): maks jarak 15 km, maks berat 5 kg.
  // - T-Mart / T-Shop: nama toko + daftar belanja wajib diisi bebas
  //   (tanpa katalog/merchant yang dikarang); perkiraan harga barang
  //   opsional. Harga barang dibayar pelanggan ke driver saat barang
  //   diterima (tunai, v1).
  const storeName = body.store_name != null ? String(body.store_name).trim() : null;
  const shoppingList = body.shopping_list != null ? String(body.shopping_list).trim() : null;
  const goodsEstimate = body.goods_estimate != null && body.goods_estimate !== ""
    ? Math.round(Number(body.goods_estimate))
    : null;
  if (goodsEstimate != null && (!Number.isFinite(goodsEstimate) || goodsEstimate < 0)) {
    return fail("goods_estimate harus angka >= 0.", 400, "INVALID_BODY");
  }
  const packageWeightKg = body.package_weight_kg != null && body.package_weight_kg !== ""
    ? Number(body.package_weight_kg)
    : null;
  if (packageWeightKg != null && (!Number.isFinite(packageWeightKg) || packageWeightKg <= 0)) {
    return fail("package_weight_kg harus angka > 0.", 400, "INVALID_BODY");
  }
  if (serviceKey === "dhemat") {
    if (distanceKm > 15) {
      return fail("Delivery Hemat (Same Day) hanya untuk jarak maks. 15 km. Untuk jarak lebih jauh, pilih Delivery Motor.", 400, "DISTANCE_LIMIT");
    }
    if (packageWeightKg == null) {
      return fail("Berat paket wajib diisi untuk Delivery Hemat (maks. 5 kg).", 400, "INVALID_BODY");
    }
    if (packageWeightKg > 5) {
      return fail("Delivery Hemat (Same Day) hanya untuk paket maks. 5 kg. Untuk paket lebih berat, pilih Delivery Motor.", 400, "WEIGHT_LIMIT");
    }
  }
  if (serviceKey === "tmart" || serviceKey === "tshop") {
    if (!storeName) {
      return fail("Nama toko wajib diisi (toko yang ditunjuk pelanggan).", 400, "INVALID_BODY");
    }
    if (!shoppingList) {
      return fail("Daftar belanja wajib diisi.", 400, "INVALID_BODY");
    }
  }
  const durationMin = body.duration_min != null ? Math.max(1, Math.round(Number(body.duration_min))) : null;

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
    return fail("Nama dan nomor HP penumpang harus diisi berpasangan (keduanya diisi bila order untuk orang lain).", 400, "INVALID_BODY");
  }
  if (guestPhoneSet && guestPhone.replace(/\D/g, "").length < 9) {
    return fail("Nomor HP penumpang minimal 9 digit angka.", 400, "INVALID_BODY");
  }
  let scheduledAt = null;
  if (body.scheduled_at != null && String(body.scheduled_at).trim() !== "") {
    const parsed = new Date(String(body.scheduled_at).trim());
    if (Number.isNaN(parsed.getTime())) {
      return fail("scheduled_at harus tanggal yang valid (format ISO 8601).", 400, "INVALID_BODY");
    }
    const nowMs = Date.now();
    if (parsed.getTime() <= nowMs) {
      return fail("Waktu penjemputan harus di masa depan.", 400, "INVALID_BODY");
    }
    if (parsed.getTime() > nowMs + 30 * 24 * 60 * 60 * 1000) {
      return fail("Waktu penjemputan maksimal 30 hari ke depan.", 400, "INVALID_BODY");
    }
    scheduledAt = parsed.toISOString();
  }
  // Order terjadwal dibuat berstatus SCHEDULED (belum dicarikan driver);
  // order biasa tetap SEARCHING seperti sebelumnya.
  const initialStatus = scheduledAt ? "SCHEDULED" : "SEARCHING";

  const fare = await calculateFare(serviceKey, distanceKm);
  if (!fare) return fail("Layanan ini belum punya tarif.", 400, "NO_TARIFF");

  try {
    const { rows } = await query(
      `INSERT INTO tinulung_orders
         (customer_id, customer_name, customer_phone, service_type, variant,
          pickup_address, pickup_lat, pickup_lng,
          destination_address, destination_lat, destination_lng,
          distance_km, duration_min, fare_snapshot, total_fare,
          payment_method, status, version,
          store_name, shopping_list, goods_estimate, package_weight_kg,
          guest_name, guest_phone, scheduled_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,1,$18,$19,$20,$21,$22,$23,$24)
       RETURNING *`,
      [
        customer.id,
        customer.name ?? body.customer_name ?? null,
        customer.phone ?? body.customer_phone ?? null,
        FALLBACK_TARIFFS[serviceKey].service_type,
        FALLBACK_TARIFFS[serviceKey].variant,
        body.pickup_address,
        pickupLat,
        pickupLng,
        body.destination_address,
        destLat,
        destLng,
        distanceKm,
        durationMin,
        JSON.stringify(fare.snapshot),
        fare.total,
        paymentMethod,
        initialStatus,
        storeName,
        shoppingList,
        goodsEstimate,
        packageWeightKg,
        guestNameSet ? guestName : null,
        guestPhoneSet ? guestPhone : null,
        scheduledAt,
      ],
    );
    const order = rows[0];
    await writeStateLog(query, {
      order_id: order.id,
      from_status: null,
      to_status: initialStatus,
      actor_id: customer.id,
      actor_role: "CUSTOMER",
      note: scheduledAt ? "Order terjadwal dibuat." : "Order dibuat.",
    }).catch(() => {});
    // Respons TANPA info driver/pendapatan (driver belum ditugaskan).
    return ok({ order: serializeOrder(order) }, 201);
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function GET(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { customer } = auth;
  const params = new URL(request.url).searchParams;
  const customerId = params.get("customer_id");
  if (customerId && customerId !== customer.id && !await isAdmin(request)) {
    return fail("Hanya boleh melihat order milik sendiri.", 403, "FORBIDDEN");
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
    return dbErrorResponse(err);
  }
}
