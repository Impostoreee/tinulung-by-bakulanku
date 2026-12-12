// GET /api/tinulung/drivers/me/chats — daftar percakapan driver:
// order yang punya pesan chat (driver yang ditugaskan). Per baris:
// id order, layanan, nama penumpang, pesan terakhir (+ waktu + jenis
// lampiran), jumlah belum dibaca, status order. Urutan: order aktif
// dulu (ASSIGNED/ARRIVED/IN_TRIP), lalu riwayat terbaru. Percakapan
// order selesai/batal tetap tampil sebagai riwayat — chat-nya baca-saja
// (GET chat mengembalikan chat_closed).
//
// RETENSI 24 JAM (Andrea 11 Des 2026): percakapan order COMPLETED
// yang sudah lewat 24 jam sejak selesai TIDAK tampil sama sekali
// (kartu + nama customer hilang) dan baris pesannya dihapus permanen
// secara malas saat daftar ini dibaca (purgeExpiredChats). Sebelum
// terhapus, baris order COMPLETED membawa completed_at +
// chat_delete_at (ISO) supaya UI bisa menampilkan penanda sisa waktu;
// order aktif/batal: keduanya null.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { getDriver } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import {
  chatRetentionState,
  purgeExpiredChats,
  ORDER_COMPLETED_AT_SQL,
  ORDER_CHAT_EXPIRED_SQL,
} from "../../../../../lib/tinulung-chat-retention.js";

export async function GET(request) {
  const lang = await getServerLang();
  const driver = await getDriver(request);
  if (!driver) {
    return fail(serverErr(lang, "srv.auth.forbidden"), 403, "FORBIDDEN");
  }
  try {
    // Hapus permanen chat yang sudah lewat batas 24 jam (malas, saat
    // dibaca). Best-effort: saringan SQL di bawah tetap
    // menyembunyikan percakapan kedaluwarsa walau penghapusan fisik
    // gagal di panggilan ini.
    await purgeExpiredChats(query, { driverId: driver.id }).catch((err) =>
      console.error("[tinulung] purge chat kedaluwarsa (driver) gagal", err.message),
    );
    const { rows } = await query(
      `SELECT o.id AS order_id, o.service_type, o.variant,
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
        WHERE o.driver_id = $1
          AND NOT ${ORDER_CHAT_EXPIRED_SQL}
        ORDER BY (o.status IN ('ASSIGNED', 'ARRIVED', 'IN_TRIP')) DESC,
                 m.created_at DESC
        LIMIT 50`,
      [driver.id],
    );
    const now = new Date();
    return ok({
      chats: rows.map((r) => {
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
      }),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
