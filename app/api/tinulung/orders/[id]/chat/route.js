// GET/POST /api/tinulung/orders/[id]/chat — chat pelanggan <-> driver.
// Hanya customer pemilik & driver order itu, dan hanya saat order
// ASSIGNED / ARRIVED / IN_TRIP. Di luar itu 403/409.
// REALTIME: pesan yang dikirim (POST) diterbitkan sebagai event
// `chat:message` ke channel privat order (Pusher bila dikonfigurasi;
// selalu dicatat ke outbox tinulung_realtime_events). Klien menerima
// lewat WebSocket, atau polling cerdas GET ?since=<ISO> /
// GET /orders/[id]/events (hanya pesan baru). Pesan tersimpan di
// tinulung_chat_messages.
import {
  ok,
  fail,
  readJson,
  pagination,
  pageMeta,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireCustomerOrDriver, getSessionUser } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { publishOrderEvent, realtimeEnabled } from "../../../../../lib/tinulung-realtime.js";

const CHAT_ACTIVE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

async function authorize(request, orderId, lang) {
  const { rows } = await query("SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1", [orderId]);
  const order = rows[0];
  if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
  const user = await getSessionUser(request);
  let sender = null;
  if (user?.role === "CUSTOMER" && order.customer_id === user.id) {
    sender = { id: user.id, role: "CUSTOMER" };
  } else if (user?.role === "DRIVER" && user.driver_id && order.driver_id === user.driver_id) {
    sender = { id: user.driver_id, role: "DRIVER" };
  }
  if (!sender) return { error: fail(serverErr(lang, "srv.chat.only_parties"), 403, "FORBIDDEN") };
  return { order, sender };
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const params = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(params);
  // ?since=<ISO> — polling cerdas: hanya pesan setelah waktu itu.
  const sinceRaw = params.get("since");
  const sinceDate = sinceRaw ? new Date(sinceRaw) : null;
  const since =
    sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate.toISOString() : null;
  try {
    const authz = await authorize(request, id, lang);
    if (authz.error) return authz.error;
    const { order } = authz;
    if (!CHAT_ACTIVE_STATUSES.includes(order.status)) {
      return fail(serverErr(lang, "srv.chat.closed", { statuses: CHAT_ACTIVE_STATUSES.join("/"), status: order.status }), 409, "CHAT_CLOSED");
    }
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_chat_messages
        WHERE order_id = $1${since ? " AND created_at > $2" : ""}`,
      since ? [id, since] : [id],
    );
    const listParams = since ? [id, since, limit, offset] : [id, limit, offset];
    const { rows } = await query(
      `SELECT id, order_id, sender_id, sender_role, message, is_read, created_at
         FROM tinulung_chat_messages
        WHERE order_id = $1${since ? " AND created_at > $2" : ""}
        ORDER BY created_at ASC
        LIMIT $${since ? 3 : 2} OFFSET $${since ? 4 : 3}`,
      listParams,
    );
    return ok({
      order_id: id,
      realtime: realtimeEnabled() ? "pusher" : "polling",
      realtime_note: realtimeEnabled()
        ? serverErr(lang, "srv.chat.realtime_on")
        : serverErr(lang, "srv.chat.realtime_off"),
      messages: rows,
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const message = String(body.message ?? "").trim();
  if (!message) return fail(serverErr(lang, "srv.chat.message_required"), 400, "INVALID_BODY");
  if (message.length > 2000) return fail(serverErr(lang, "srv.chat.message_too_long"), 400, "INVALID_BODY");
  try {
    const authz = await authorize(request, id, lang);
    if (authz.error) return authz.error;
    const { order, sender } = authz;
    if (!CHAT_ACTIVE_STATUSES.includes(order.status)) {
      return fail(serverErr(lang, "srv.chat.closed", { statuses: CHAT_ACTIVE_STATUSES.join("/"), status: order.status }), 409, "CHAT_CLOSED");
    }
    const receiverId = sender.role === "CUSTOMER" ? order.driver_id : order.customer_id;
    const { rows } = await query(
      `INSERT INTO tinulung_chat_messages
         (order_id, sender_id, sender_role, receiver_id, message, is_read)
       VALUES ($1,$2,$3,$4,$5,false)
       RETURNING id, order_id, sender_id, sender_role, message, is_read, created_at`,
      [id, sender.id, sender.role, receiverId, message],
    );
    // Teruskan ke lawan bicara lewat realtime (best-effort; pesan sudah
    // tersimpan — publish gagal tidak membuat kirim gagal).
    await publishOrderEvent({
      orderId: id,
      event: "chat:message",
      payload: { message: rows[0] },
    });
    return ok({ message: rows[0] }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
