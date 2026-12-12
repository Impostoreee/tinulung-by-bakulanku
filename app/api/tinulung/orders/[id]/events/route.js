// GET /api/tinulung/orders/[id]/events?since=<ISO> — polling cerdas
// (fallback bila WebSocket/Pusher tidak tersedia) + catch-up saat connect.
// Mengembalikan event order sejak `since` dari outbox
// tinulung_realtime_events (migrasi 003): chat:message, order:status,
// location:update — bentuk payload SAMA seperti yang dikirim lewat
// WebSocket, jadi hook klien memakai satu jalur dispatch.
// Respons selalu menyertakan snapshot terkini (status + version +
// driver_location) supaya klien tidak perlu GET detail order terpisah.
//
// Hanya pihak order itu (pelanggan pemilik / driver yang ditugaskan /
// admin). Bila tabel outbox belum ada (migrasi 003 belum dijalankan),
// event chat disintesis dari tinulung_chat_messages dan status/lokasi
// dari snapshot — endpoint tetap berguna.
// driver_location untuk pelanggan hanya saat trip aktif
// (ASSIGNED/ARRIVED/IN_TRIP); driver/admin selalu (bila ada).
//
// RETENSI 24 JAM (Andrea 11 Des 2026; order batal ikut sejak paket
// bug sedang poin 6): payload event chat:message di outbox memuat
// isi pesan, jadi jalur ini ikut menegakkan batas 24 jam setelah
// COMPLETED/CANCELLED — lewat batas, chat order dihapus permanen
// (termasuk event chat-nya) dan event chat:message tidak pernah
// dikembalikan lagi. Respons membawa chat_deleted + chat_delete_at.
import {
  ok,
  fail,
  authorizeOrderParty,
  driverLocationPayload,
  CHAT_ACTIVE_STATUSES,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireCustomerOrDriver, getSessionUser } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { realtimeEnabled } from "../../../../../lib/tinulung-realtime.js";
import {
  chatRetentionState,
  isChatRetentionStatus,
  resolveChatEndedAt,
  purgeOrderChat,
} from "../../../../../lib/tinulung-chat-retention.js";

function parsePayload(raw) {
  if (raw == null) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return raw;
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const params = new URL(request.url).searchParams;
  const sinceRaw = params.get("since");
  const sinceDate = sinceRaw ? new Date(sinceRaw) : null;
  const since = sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate.toISOString() : null;
  try {
    const { rows } = await query(
      `SELECT o.*, d.last_lat AS driver_last_lat, d.last_lng AS driver_last_lng,
              d.last_location_at AS driver_last_location_at,
              d.last_bearing AS driver_last_bearing
         FROM tinulung_orders o
         LEFT JOIN tinulung_drivers d ON d.id = o.driver_id
        WHERE o.id = $1 LIMIT 1`,
      [id],
    );
    const order = rows[0];
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    const user = await getSessionUser(request);
    const party = authorizeOrderParty(user, order);
    if (!party.allowed) {
      return fail(serverErr(lang, "srv.order.forbidden_view"), 403, "FORBIDDEN");
    }

    // Retensi chat 24 jam setelah COMPLETED/CANCELLED (lihat header).
    let retention = chatRetentionState({ status: order.status });
    if (isChatRetentionStatus(order.status)) {
      const endedAt = await resolveChatEndedAt(query, id, order.status, order.updated_at);
      retention = chatRetentionState({ status: order.status, endedAt });
      if (retention.chat_deleted) {
        await purgeOrderChat(query, id).catch((err) =>
          console.error("[tinulung] gagal menghapus chat kedaluwarsa order", id, err.message),
        );
      }
    }

    const isAdmin = user?.role === "ADMIN";
    const isAssignedDriver = user?.role === "DRIVER" && user.driver_id === order.driver_id;
    const showLocationToCustomer =
      user?.role === "CUSTOMER" && CHAT_ACTIVE_STATUSES.includes(order.status);
    const driverLocation =
      order.driver_id && order.driver_last_lat != null && (isAdmin || isAssignedDriver || showLocationToCustomer)
        ? driverLocationPayload({
            last_lat: order.driver_last_lat,
            last_lng: order.driver_last_lng,
            last_location_at: order.driver_last_location_at,
            last_bearing: order.driver_last_bearing,
          })
        : null;

    let events = [];
    let outboxOk = true;
    try {
      const where = ["order_id = $1"];
      const values = [id];
      if (since) {
        values.push(since);
        where.push(`created_at > $${values.length}`);
      }
      const { rows: eventRows } = await query(
        `SELECT id, order_id, event, payload, created_at
           FROM tinulung_realtime_events
          WHERE ${where.join(" AND ")}
          ORDER BY created_at ASC
          LIMIT 100`,
        values,
      );
      events = eventRows.map((r) => ({
        id: r.id,
        created_at: r.created_at,
        ...parsePayload(r.payload),
      }));
    } catch {
      // Tabel outbox belum ada (migrasi 003 belum dijalankan) -> fallback
      // sintesis di bawah dari chat + snapshot.
      outboxOk = false;
    }

    if (!outboxOk) {
      // Sintesis event chat dari tabel pesan (tanpa outbox).
      const chatWhere = ["order_id = $1"];
      const chatValues = [id];
      if (since) {
        chatValues.push(since);
        chatWhere.push(`created_at > $${chatValues.length}`);
      }
      const { rows: chatRows } = await query(
        `SELECT id, order_id, sender_id, sender_role, message, is_read, created_at
           FROM tinulung_chat_messages
          WHERE ${chatWhere.join(" AND ")}
          ORDER BY created_at ASC
          LIMIT 100`,
        chatValues,
      );
      events = chatRows.map((m) => ({
        id: `chat-${m.id}`,
        event: "chat:message",
        order_id: id,
        message: m,
        at: m.created_at,
        created_at: m.created_at,
      }));
    }

    // Saringan pertahanan: walau penghapusan fisik gagal, isi chat
    // yang sudah lewat batas tidak pernah keluar lewat jalur ini.
    if (retention.chat_deleted) {
      events = events.filter((ev) => ev.event !== "chat:message");
    }

    return ok({
      order_id: id,
      status: order.status,
      chat_deleted: retention.chat_deleted,
      completed_at: retention.completed_at,
      cancelled_at: retention.cancelled_at,
      chat_delete_at: retention.chat_delete_at,
      version: order.version ?? null,
      updated_at: order.updated_at ?? null,
      driver_location: driverLocation,
      realtime: realtimeEnabled() ? "pusher" : "polling",
      events,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
