// GET /api/tinulung/orders/chat-list — daftar percakapan chat pelanggan
// (ITEM 2 chat inbox, 11 Des 2026): semua order milik pelanggan yang
// login yang punya pesan chat, terbaru dulu (diurutkan waktu pesan
// terakhir). Tiap item: order_id, nama driver (bila ada), layanan /
// varian, cuplikan pesan terakhir, waktu pesan terakhir, dan jumlah
// pesan belum dibaca dari driver (is_read = false, sender_role =
// DRIVER). Anti-IDOR: customer_id diambil dari sesi, bukan parameter.
// Tidak ada migrasi baru — kolom is_read sudah ada sejak migrasi 001
// (kolom `message` sejak migrasi 003).
// Paging (ITEM 14, 11 Des 2026): ?page= & ?limit= (default 20, maks
// 100) + pagination { page, limit, total, total_pages } di respons —
// klien tahu habis saat page >= total_pages. Tiebreaker o.id DESC
// supaya urutan stabil antar halaman (tidak ada duplikat walau waktu
// pesan terakhir sama persis).
//
// RETENSI 24 JAM (Andrea 11 Des 2026; order batal ikut sejak paket
// bug sedang poin 6, 12 Des 2026): percakapan order COMPLETED/
// CANCELLED yang sudah lewat 24 jam sejak selesai/batal hilang dari
// daftar ini (nama driver tidak terlihat lagi) dan baris pesannya
// dihapus permanen secara malas saat daftar dibaca — sama seperti
// sisi driver, karena baris yang terhapus hilang untuk kedua pihak.
// Sebelum terhapus, item order berakhir membawa completed_at/
// cancelled_at + chat_delete_at (ISO); order aktif: semuanya null.
import {
  ok,
  pagination,
  pageMeta,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  chatRetentionState,
  purgeExpiredChats,
  ORDER_CHAT_ENDED_AT_SQL,
  ORDER_CHAT_EXPIRED_SQL,
} from "../../../../lib/tinulung-chat-retention.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const { customer } = auth;
  const params = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(params);
  try {
    await purgeExpiredChats(query, { customerId: customer.id }).catch((err) =>
      console.error("[tinulung] purge chat kedaluwarsa (customer) gagal", err.message),
    );
    const totalRes = await query(
      `SELECT COUNT(DISTINCT o.id)::int AS total
         FROM tinulung_orders o
         JOIN tinulung_chat_messages m ON m.order_id = o.id
        WHERE o.customer_id = $1
          AND NOT ${ORDER_CHAT_EXPIRED_SQL}`,
      [customer.id],
    );
    const { rows } = await query(
      `SELECT o.id AS order_id, o.service_type, o.variant, o.status,
              d.name AS driver_name,
              ${ORDER_CHAT_ENDED_AT_SQL} AS ended_at,
              m.message AS last_message, m.created_at AS last_message_at,
              m.sender_role AS last_sender_role,
              m.attachment_type AS last_attachment_type,
              (SELECT COUNT(*)::int FROM tinulung_chat_messages cm
                WHERE cm.order_id = o.id AND cm.sender_role = 'DRIVER'
                  AND cm.is_read = false) AS unread_count
         FROM tinulung_orders o
         LEFT JOIN tinulung_drivers d ON d.id = o.driver_id
         JOIN LATERAL (
           SELECT message, created_at, sender_role, attachment_type
             FROM tinulung_chat_messages
            WHERE order_id = o.id
            ORDER BY created_at DESC, id DESC
            LIMIT 1
         ) m ON true
        WHERE o.customer_id = $1
          AND NOT ${ORDER_CHAT_EXPIRED_SQL}
        ORDER BY m.created_at DESC, o.id DESC
        LIMIT $2 OFFSET $3`,
      [customer.id, limit, offset],
    );
    const now = new Date();
    return ok({
      conversations: rows.map((r) => {
        const retention = chatRetentionState({
          status: r.status,
          endedAt: r.ended_at,
          now,
        });
        return {
          order_id: r.order_id,
          service_type: r.service_type,
          variant: r.variant,
          status: r.status,
          driver_name: r.driver_name,
          completed_at: retention.completed_at,
          cancelled_at: retention.cancelled_at,
          chat_delete_at: retention.chat_delete_at,
          last_message: r.last_message ?? "",
          last_message_at: r.last_message_at,
          last_sender_role: r.last_sender_role,
          last_attachment_type: r.last_attachment_type,
          unread_count: r.unread_count ?? 0,
        };
      }),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
