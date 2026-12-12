// Query + serialisasi daftar percakapan driver (tab Pesan).
// Dipisah dari route supaya bisa diuji node tanpa DB.
//
// BUG 12 Des 2026: parameter $1 dipakai dua kali — receiver_id
// (text) dengan cast $1::text dan o.driver_id (uuid) tanpa cast.
// Cast text memaksa tipe parameter jadi text, lalu
// "uuid = text" gagal (operator does not exist) -> 500 untuk SEMUA
// driver, halaman Pesan selalu error. Perbaikan: cast eksplisit di
// kedua sisi ($1::uuid untuk driver_id, $1::text untuk receiver_id)
// supaya tipe parameter tetap unknown dan keduanya sah.
import {
  chatRetentionState,
  ORDER_COMPLETED_AT_SQL,
  ORDER_CHAT_EXPIRED_SQL,
} from "./tinulung-chat-retention.js";

export const DRIVER_CHATS_SQL = `SELECT o.id AS order_id, o.service_type, o.variant,
              o.customer_name, o.status, o.pickup_address,
              o.destination_address, o.created_at AS order_created_at,
              CASE WHEN o.status = 'COMPLETED'
                   THEN ${ORDER_COMPLETED_AT_SQL} END AS completed_at,
              m.id AS last_id, m.message AS last_message,
              m.sender_role AS last_sender_role,
              m.attachment_type AS last_attachment_type,
              m.attachment_name AS last_attachment_name,
              m.created_at AS last_at,
              (SELECT COUNT(*)::int FROM tinulung_chat_messages
                WHERE order_id = o.id AND receiver_id = $1::text AND is_read = false
              ) AS unread_count
         FROM tinulung_orders o
         JOIN LATERAL (
           SELECT * FROM tinulung_chat_messages
            WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1
         ) m ON true
        WHERE o.driver_id = $1::uuid
          AND NOT ${ORDER_CHAT_EXPIRED_SQL}
        ORDER BY (o.status IN ('ASSIGNED', 'ARRIVED', 'IN_TRIP')) DESC,
                 m.created_at DESC
        LIMIT 50`;

export function serializeDriverChatRow(r, now = new Date()) {
  const retention = chatRetentionState({
    status: r.status,
    completedAt: r.completed_at,
    now,
  });
  return {
    order_id: r.order_id,
    service_type: r.service_type ?? null,
    variant: r.variant ?? null,
    customer_name: r.customer_name ?? null,
    status: r.status ?? null,
    pickup_address: r.pickup_address ?? null,
    destination_address: r.destination_address ?? null,
    order_created_at: r.order_created_at ?? null,
    completed_at: retention.completed_at,
    chat_delete_at: retention.chat_delete_at,
    last_message: r.last_message ?? "",
    last_sender_role: r.last_sender_role ?? null,
    last_attachment_type: r.last_attachment_type ?? null,
    last_attachment_name: r.last_attachment_name ?? null,
    last_at: r.last_at ?? null,
    unread_count: r.unread_count ?? 0,
  };
}
