// GET/POST /api/tinulung/orders/[id]/chat — chat pelanggan <-> driver.
// Hanya customer pemilik & driver order itu, dan hanya saat order
// ASSIGNED / ARRIVED / IN_TRIP. Di luar itu 403/409.
// REALTIME DITUNDA: belum ada WebSocket — klien melakukan polling GET
// berkala (mis. tiap 3–5 detik). Pesan tersimpan di tinulung_chat_messages.
import {
  ok,
  fail,
  readJson,
  pagination,
  pageMeta,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { requireCustomerOrDriver, getCustomer, getDriver } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

const CHAT_ACTIVE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

async function authorize(request, orderId) {
  const { rows } = await query("SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1", [orderId]);
  const order = rows[0];
  if (!order) return { error: fail("Order tidak ditemukan.", 404, "NOT_FOUND") };
  const customer = getCustomer(request);
  const driver = getDriver(request);
  let sender = null;
  if (customer && order.customer_id === customer.id) {
    sender = { id: customer.id, role: "CUSTOMER" };
  } else if (driver && order.driver_id === driver.id) {
    sender = { id: driver.id, role: "DRIVER" };
  }
  if (!sender) return { error: fail("Chat hanya untuk pelanggan & driver order ini.", 403, "FORBIDDEN") };
  return { order, sender };
}

export async function GET(request, context) {
  const auth = requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const params = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(params);
  try {
    const authz = await authorize(request, id);
    if (authz.error) return authz.error;
    const { order } = authz;
    if (!CHAT_ACTIVE_STATUSES.includes(order.status)) {
      return fail(`Chat hanya aktif saat order ${CHAT_ACTIVE_STATUSES.join("/")} (status saat ini: ${order.status}).`, 409, "CHAT_CLOSED");
    }
    const totalRes = await query(
      "SELECT COUNT(*)::int AS total FROM tinulung_chat_messages WHERE order_id = $1",
      [id],
    );
    const { rows } = await query(
      `SELECT id, order_id, sender_id, sender_role, message, is_read, created_at
         FROM tinulung_chat_messages
        WHERE order_id = $1
        ORDER BY created_at ASC
        LIMIT $2 OFFSET $3`,
      [id, limit, offset],
    );
    return ok({
      order_id: id,
      realtime: "polling",
      realtime_note: "WebSocket realtime ditunda — lakukan polling GET berkala.",
      messages: rows,
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function POST(request, context) {
  const auth = requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const message = String(body.message ?? "").trim();
  if (!message) return fail("message wajib diisi.", 400, "INVALID_BODY");
  if (message.length > 2000) return fail("message maksimal 2000 karakter.", 400, "INVALID_BODY");
  try {
    const authz = await authorize(request, id);
    if (authz.error) return authz.error;
    const { order, sender } = authz;
    if (!CHAT_ACTIVE_STATUSES.includes(order.status)) {
      return fail(`Chat hanya aktif saat order ${CHAT_ACTIVE_STATUSES.join("/")} (status saat ini: ${order.status}).`, 409, "CHAT_CLOSED");
    }
    const receiverId = sender.role === "CUSTOMER" ? order.driver_id : order.customer_id;
    const { rows } = await query(
      `INSERT INTO tinulung_chat_messages
         (order_id, sender_id, sender_role, receiver_id, message, is_read)
       VALUES ($1,$2,$3,$4,$5,false)
       RETURNING id, order_id, sender_id, sender_role, message, is_read, created_at`,
      [id, sender.id, sender.role, receiverId, message],
    );
    return ok({ message: rows[0] }, 201);
  } catch (err) {
    return dbErrorResponse(err);
  }
}
