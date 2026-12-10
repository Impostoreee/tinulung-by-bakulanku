// Helper bersama route API Tinulung: format respons, paginasi, masking,
// haversine, serialisasi order, state log, ledger, dan logika batal order.
// Semua respons API: { ok: true, data } atau { ok: false, error, code }.

import { query, withTransaction, isDbNotConfigured } from "./tinulung-db.js";

// ---------- respons ----------
export function ok(data, status = 200) {
  return Response.json({ ok: true, data }, { status });
}

export function fail(message, status = 400, code = null) {
  const body = { ok: false, error: message };
  if (code) body.code = code;
  return Response.json(body, { status });
}

// Ubah error DB menjadi respons HTTP. DB belum dikonfigurasi -> 503,
// sisanya 500 tanpa membocorkan detail SQL ke klien.
export function dbErrorResponse(err) {
  if (isDbNotConfigured(err)) {
    return fail(
      "Database belum dikonfigurasi (DATABASE_URL kosong atau tabel tinulung_* belum dibuat).",
      503,
      "DB_NOT_CONFIGURED",
    );
  }
  console.error("[tinulung]", err);
  return fail("Kesalahan server.", 500, "INTERNAL");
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

// ---------- masking & geo ----------
// +6281234560987 -> +62812****0987 (dipakai di semua respons ke pihak lain).
export function maskPhone(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length < 8) return "****";
  return `+${digits.slice(0, 5)}****${digits.slice(-4)}`;
}

// Normalisasi nomor HP Indonesia ke E.164 (+62...). Mengembalikan null bila tidak valid.
export function normalizePhone(raw) {
  if (raw == null) return null;
  let d = String(raw).replace(/[\s\-().]/g, "");
  if (d.startsWith("+62")) d = d.slice(1);
  else if (d.startsWith("62")) d = d;
  else if (d.startsWith("0")) d = "62" + d.slice(1);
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
export function publicFareSnapshot(snap) {
  if (!snap) return null;
  return {
    service_key: snap.service_key ?? null,
    variant: snap.variant ?? null,
    distance_km: snap.distance_km ?? null,
    total: snap.total ?? snap.total_fare ?? null,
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

export function serializeOrder(row, { admin = false } = {}) {
  if (!row) return null;
  const snap = parseSnapshot(row);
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
    fare: admin ? snap : publicFareSnapshot(snap),
    total_fare: row.total_fare ?? null,
    payment_method: row.payment_method ?? null,
    status: row.status ?? null,
    driver_id: row.driver_id ?? null,
    cancelled_at: row.cancelled_at ?? null,
    version: row.version ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

export function serializeDriver(row, { selfOrAdmin = false } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name ?? null,
    phone: selfOrAdmin ? (row.phone ?? null) : maskPhone(row.phone),
    email: row.email ?? null,
    vehicle_type: row.vehicle_type ?? null,
    vehicle_brand: row.vehicle_brand ?? null,
    vehicle_plate: row.vehicle_plate ?? null,
    status: row.status ?? null,
    is_online: row.is_online ?? false,
    rating_avg: row.rating_avg != null ? Number(row.rating_avg) : null,
    rating_count: row.rating_count ?? 0,
    last_location_at: row.last_location_at ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

// ---------- state machine order ----------
export const ORDER_TRANSITIONS = {
  SEARCHING: ["ASSIGNED", "CANCELLED"],
  ASSIGNED: ["ARRIVED", "CANCELLED"],
  ARRIVED: ["IN_TRIP", "CANCELLED"],
  IN_TRIP: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

export const ACTIVE_ORDER_STATUSES = ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"];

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
// Akun ledger: CUSTOMER_WALLET:<customer_id>, DRIVER_PAYABLE:<driver_id>, PLATFORM.
// Idempotency: idempotency_key unik; ON CONFLICT DO NOTHING = replay aman.
export async function insertLedger(client, { account, ref_type, ref_id, debit = 0, credit = 0, idempotency_key, description = null }) {
  const { rows } = await client.query(
    `INSERT INTO tinulung_ledger_entries
       (account, ref_type, ref_id, debit, credit, idempotency_key, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING *`,
    [account, ref_type, ref_id ?? null, debit, credit, idempotency_key, description],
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

// ---------- batal order (dipakai PATCH status + POST /cancel) ----------
// Hanya dari SEARCHING/ASSIGNED/ARRIVED. Bila order sudah dibayar Saldo
// (ada entri ledger pay:<order_id>), refund penuh ke dompet pelanggan
// dengan idempotency key refund:<order_id>. Tunai/QRIS tidak di-refund
// lewat jalur ini (tunai belum dibayar; QRIS belum live).
export async function cancelOrderInTx(client, order, actor) {
  if (!["SEARCHING", "ASSIGNED", "ARRIVED"].includes(order.status)) {
    const err = new Error(`Order berstatus ${order.status} tidak bisa dibatalkan.`);
    err.code = "INVALID_TRANSITION";
    throw err;
  }
  const { rows } = await client.query(
    `UPDATE tinulung_orders
        SET status = 'CANCELLED', cancelled_at = now(), version = version + 1,
            updated_at = now()
      WHERE id = $1 AND status = $2
      RETURNING *`,
    [order.id, order.status],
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
      const driverShare = Math.round(total * 0.95);
      const platformShare = total - driverShare;
      const credit = await insertLedger(client, {
        account: `CUSTOMER_WALLET:${order.customer_id}`,
        ref_type: "REFUND",
        ref_id: order.id,
        credit: total,
        idempotency_key: `refund:${order.id}`,
        description: `Refund pembatalan order ${order.id}`,
      });
      if (credit) {
        // Balikkan sisi driver/platform hanya bila bagi hasil sudah dicatat.
        if (order.driver_id) {
          await insertLedger(client, {
            account: `DRIVER_PAYABLE:${order.driver_id}`,
            ref_type: "REFUND",
            ref_id: order.id,
            debit: driverShare,
            idempotency_key: `refund:${order.id}:driver`,
            description: `Refund pembatalan order ${order.id}`,
          });
        }
        await insertLedger(client, {
          account: "PLATFORM",
          ref_type: "REFUND",
          ref_id: order.id,
          debit: platformShare,
          idempotency_key: `refund:${order.id}:platform`,
          description: `Refund pembatalan order ${order.id}`,
        });
        refunded = true;
      } else {
        refunded = true; // refund sudah pernah dicatat (replay)
      }
    }
  }

  await writeStateLog(client, {
    order_id: order.id,
    from_status: order.status,
    to_status: "CANCELLED",
    actor_id: actor?.id ?? null,
    actor_role: actor?.role ?? null,
    note: refunded ? "Dibatalkan; saldo dikembalikan penuh." : "Dibatalkan.",
  });
  return { order: updated, refunded };
}

export { query, withTransaction };
