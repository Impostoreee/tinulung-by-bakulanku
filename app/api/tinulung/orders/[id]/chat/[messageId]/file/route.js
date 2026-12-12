// GET /api/tinulung/orders/[id]/chat/[messageId]/file — unduh file
// lampiran pesan chat. BUKAN URL publik: hanya admin, driver yang
// ditugaskan ke order itu, atau pelanggan pemilik order (sesi backend).
// File tersimpan sebagai bytea di Postgres (migrasi 020), dikirim
// langsung dengan Content-Type aslinya. Gambar dikirim inline (tampil
// sebagai thumbnail di bubble chat); dokumen dikirim sebagai attachment
// (unduh).
// RETENSI 24 JAM (Andrea 11 Des 2026; order batal ikut sejak paket
// bug sedang poin 6): lampiran ikut terhapus permanen 24 jam
// setelah order COMPLETED/CANCELLED — lewat batas, jalur ini
// memicu penghapusan malas dan menjawab 404 seperti file tidak ada.
import { fail, dbErrorResponse } from "../../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../../lib/i18n/server-errors";
import { getSessionUser } from "../../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../../lib/tinulung-db.js";
import {
  getChatAttachmentFile,
  safeFileName,
} from "../../../../../../../lib/tinulung-doc-storage.js";
import {
  chatRetentionState,
  isChatRetentionStatus,
  resolveChatEndedAt,
  purgeOrderChat,
} from "../../../../../../../lib/tinulung-chat-retention.js";

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id, messageId } = await context.params;
  try {
    const { rows: orderRows } = await query(
      "SELECT id, customer_id, driver_id, status, updated_at FROM tinulung_orders WHERE id = $1 LIMIT 1",
      [id],
    );
    const order = orderRows[0];
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    const user = await getSessionUser(request);
    const allowed =
      user &&
      (user.role === "ADMIN" ||
        (user.role === "CUSTOMER" && order.customer_id === user.id) ||
        (user.role === "DRIVER" && user.driver_id && order.driver_id === user.driver_id));
    if (!allowed) {
      return fail(serverErr(lang, "srv.order.forbidden_view"), 403, "FORBIDDEN");
    }
    if (isChatRetentionStatus(order.status)) {
      const endedAt = await resolveChatEndedAt(query, id, order.status, order.updated_at);
      const retention = chatRetentionState({ status: order.status, endedAt });
      if (retention.chat_deleted) {
        await purgeOrderChat(query, id).catch((err) =>
          console.error("[tinulung] gagal menghapus chat kedaluwarsa order", id, err.message),
        );
        return fail(serverErr(lang, "srv.order.not_found"), 404, "FILE_NOT_FOUND");
      }
    }
    const { rows } = await query(
      `SELECT id, order_id, attachment_type, attachment_name, attachment_mime
         FROM tinulung_chat_messages
        WHERE id = $1 AND order_id = $2 LIMIT 1`,
      [messageId, id],
    );
    const msg = rows[0];
    if (!msg || !msg.attachment_type) {
      return fail(serverErr(lang, "srv.order.not_found"), 404, "FILE_NOT_FOUND");
    }
    const stored = await getChatAttachmentFile(messageId);
    if (!stored) return fail(serverErr(lang, "srv.order.not_found"), 404, "FILE_NOT_FOUND");
    const body = stored.data; // Buffer dari bytea
    const isImage = String(stored.mime_type || "").startsWith("image/");
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": stored.mime_type || "application/octet-stream",
        "Content-Disposition": `${isImage ? "inline" : "attachment"}; filename="${safeFileName(stored.file_name)}"`,
        "Content-Length": String(stored.file_size_bytes),
        // Jangan cache di CDN/proxy bersama: file privat per sesi.
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
