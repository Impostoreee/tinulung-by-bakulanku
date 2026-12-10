// GET /api/tinulung/orders/[id] — detail order.
// PATCH /api/tinulung/orders/[id] — transisi status (optimistic locking).
//
// Anti-IDOR: GET hanya untuk customer pemilik, driver yang ditugaskan,
// atau admin; yang lain 403. Nomor HP termasker, pendapatan driver
// disembunyikan (tidak ada field pendapatan di serialisasi).
// Field yang belum ada bernilai null (bukan data palsu).
//
// PATCH: body { to_status, version }. Urutan valid:
//   SEARCHING -> ASSIGNED -> ARRIVED -> IN_TRIP -> COMPLETED
//   CANCELLED dari SEARCHING / ASSIGNED / ARRIVED.
// version mismatch -> 409. Setiap transisi ditulis ke order_state_logs.
// Catatan: PATCH ke CANCELLED tidak me-refund saldo; refund hanya lewat
// POST /orders/[id]/cancel (supaya pemanggil sadar ada pengembalian dana).
import {
  ok,
  fail,
  readJson,
  serializeOrder,
  writeStateLog,
  cancelOrderInTx,
  ORDER_TRANSITIONS,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { requireCustomerOrDriver, getCustomer, getDriver, isAdmin } from "../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../lib/tinulung-db.js";

async function loadOrder(id) {
  const { rows } = await query("SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1", [id]);
  return rows[0] ?? null;
}

function canView(request, order) {
  if (isAdmin(request)) return true;
  const customer = getCustomer(request);
  if (customer && order.customer_id === customer.id) return true;
  const driver = getDriver(request);
  if (driver && order.driver_id === driver.id) return true;
  return false;
}

export async function GET(request, context) {
  const { id } = await context.params;
  try {
    const order = await loadOrder(id);
    if (!order) return fail("Order tidak ditemukan.", 404, "NOT_FOUND");
    if (!canView(request, order)) {
      return fail("Tidak berhak melihat order ini.", 403, "FORBIDDEN");
    }
    return ok({ order: serializeOrder(order, { admin: isAdmin(request) }) });
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function PATCH(request, context) {
  const auth = requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const toStatus = String(body.to_status ?? "").trim().toUpperCase();
  const version = Number(body.version);
  if (!toStatus || !Number.isInteger(version)) {
    return fail("Body wajib berisi to_status dan version (angka).", 400, "INVALID_BODY");
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [id],
      );
      const order = rows[0];
      if (!order) return { error: fail("Order tidak ditemukan.", 404, "NOT_FOUND") };
      if (!canView(request, order) && !isAdmin(request)) {
        return { error: fail("Tidak berhak mengubah order ini.", 403, "FORBIDDEN") };
      }
      if (toStatus === "CANCELLED") {
        // Batal via PATCH: status saja — refund saldo hanya lewat /cancel.
        if (!ORDER_TRANSITIONS[order.status]?.includes("CANCELLED")) {
          return {
            error: fail(`Order ${order.status} tidak bisa dibatalkan.`, 409, "INVALID_TRANSITION"),
          };
        }
        const actor = auth.customer
          ? { id: auth.customer.id, role: "CUSTOMER" }
          : { id: auth.driver.id, role: "DRIVER" };
        const { order: updated } = await cancelOrderInTx(client, order, actor);
        return { data: { order: serializeOrder(updated, { admin: isAdmin(request) }) } };
      }
      if (!ORDER_TRANSITIONS[order.status]?.includes(toStatus)) {
        return {
          error: fail(`Transisi ${order.status} -> ${toStatus} tidak diizinkan.`, 409, "INVALID_TRANSITION"),
        };
      }
      if (order.version !== version) {
        return {
          error: fail(
            `Versi order sudah berubah (kirim version ${order.version} terbaru).`,
            409,
            "VERSION_CONFLICT",
          ),
        };
      }
      const updated = await client.query(
        `UPDATE tinulung_orders
            SET status = $1, version = version + 1, updated_at = now()
          WHERE id = $2 AND version = $3
          RETURNING *`,
        [toStatus, id, version],
      );
      if (updated.rows.length === 0) {
        return {
          error: fail("Versi order sudah berubah (coba lagi dengan version terbaru).", 409, "VERSION_CONFLICT"),
        };
      }
      const actor = auth.customer
        ? { id: auth.customer.id, role: "CUSTOMER" }
        : { id: auth.driver.id, role: "DRIVER" };
      await writeStateLog(client, {
        order_id: id,
        from_status: order.status,
        to_status: toStatus,
        actor_id: actor.id,
        actor_role: actor.role,
      });
      return { data: { order: serializeOrder(updated.rows[0], { admin: isAdmin(request) }) } };
    });
    if (result.error) return result.error;
    return ok(result.data);
  } catch (err) {
    if (err.code === "INVALID_TRANSITION" || err.code === "VERSION_CONFLICT") {
      return fail(err.message, 409, err.code);
    }
    return dbErrorResponse(err);
  }
}
