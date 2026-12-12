// GET/POST /api/tinulung/orders/[id]/chat — chat pelanggan <-> driver.
// Hanya customer pemilik & driver order itu.
// Kirim (POST) hanya saat order ASSIGNED / ARRIVED / IN_TRIP; di luar
// itu 409. Baca (GET) tetap bisa untuk order yang sudah selesai /
// dibatalkan — riwayat tampil baca-saja (respons membawa
// chat_closed: true), karena daftar Pesan driver menautkan riwayat.
// Pesan yang dibaca penerima ditandai is_read = true saat GET.
//
// RETENSI 24 JAM (Andrea 11 Des 2026; order batal ikut sejak paket
// bug sedang poin 6, 12 Des 2026): 24 jam setelah order COMPLETED
// atau CANCELLED seluruh pesan + lampiran order itu dihapus
// permanen. GET yang melewati batas memicu penghapusan malas itu
// lalu mengembalikan riwayat kosong + chat_deleted: true (berlaku
// driver & customer). Sebelum terhapus, respons order berakhir
// membawa completed_at/cancelled_at + chat_delete_at (ISO) untuk
// penanda sisa waktu di UI; order aktif: semuanya null,
// chat_deleted false.
//
// LAMPIRAN (migrasi 020): POST menerima JSON (teks saja, seperti dulu)
// atau multipart/form-data (teks + file, atau file saja). Jenis file:
// gambar JPG/PNG/WebP + dokumen PDF, maks 5 MB (validator dokumen
// driver yang sama; DOC/DOCX tidak didukung validator itu). Isi file
// disimpan sebagai bytea (pola dokumen driver / foto bukti); GET
// mengembalikan info lampiran + URL file lewat route /file.
// REALTIME: pesan yang dikirim (POST) diterbitkan sebagai event
// `chat:message` ke channel privat order (Pusher bila dikonfigurasi;
// selalu dicatat ke outbox tinulung_realtime_events). Klien menerima
// lewat WebSocket, atau polling cerdas GET ?since=<ISO> /
// GET /orders/[id]/events (hanya pesan baru). Pesan tersimpan di
// tinulung_chat_messages.
//
// PAGING RIWAYAT (inspeksi 11 Des 2026 temuan 14): GET tanpa ?since
// mengembalikan `limit` pesan TERBARU (bukan 20 pertama — pesan ke-21+
// dulu hilang saat chat dibuka ulang), tetap terurut lama→baru untuk
// tampilan. Pesan yang lebih lama dimuat dengan kursor
// ?before=<created_at ISO>&before_id=<uuid pesan tertua yang sudah
// tampil> — kursor (created_at, id) supaya pesan se-milis yang sama
// tidak terlewat/terduplikat. Respons membawa has_more +
// next_before { created_at, id } (null bila habis).
import {
  ok,
  fail,
  readJson,
  pagination,
  pageMeta,
  dbErrorResponse,
  serializeChatMessage,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr, serverErrForMessage } from "../../../../../lib/i18n/server-errors";
import { requireCustomerOrDriver, getSessionUser } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import { publishOrderEvent, realtimeEnabled } from "../../../../../lib/tinulung-realtime.js";
import {
  validateChatAttachmentFile,
  saveChatAttachmentFile,
  declaredBodyTooLarge,
  stripImageMetadata,
  safeFileName,
} from "../../../../../lib/tinulung-doc-storage.js";
import { moderateChatMessage, moderateChatFileName } from "../../../../../lib/tinulung-chat-moderation.js";
import {
  chatRetentionState,
  isChatRetentionStatus,
  resolveChatEndedAt,
  purgeOrderChat,
} from "../../../../../lib/tinulung-chat-retention.js";

const CHAT_ACTIVE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

const CHAT_MESSAGE_COLUMNS = `id, order_id, sender_id, sender_role, message,
  is_read, attachment_type, attachment_name, attachment_mime,
  attachment_size_bytes, created_at`;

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
  const { page, limit } = pagination(params);
  // ?since=<ISO> — polling cerdas: hanya pesan setelah waktu itu.
  const sinceRaw = params.get("since");
  const sinceDate = sinceRaw ? new Date(sinceRaw) : null;
  const since =
    sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate.toISOString() : null;
  // ?before=<ISO>&before_id=<uuid> — kursor muat pesan lebih lama.
  const beforeRaw = params.get("before");
  const beforeDate = beforeRaw ? new Date(beforeRaw) : null;
  const before =
    beforeDate && !Number.isNaN(beforeDate.getTime()) ? beforeDate.toISOString() : null;
  const beforeIdRaw = params.get("before_id") || "";
  const beforeId =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(beforeIdRaw)
      ? beforeIdRaw
      : null;
  try {
    const authz = await authorize(request, id, lang);
    if (authz.error) return authz.error;
    const { order, sender } = authz;
    const chatClosed = !CHAT_ACTIVE_STATUSES.includes(order.status);
    // Retensi 24 jam: order COMPLETED maupun CANCELLED. Lewat batas
    // -> hapus permanen sekarang (pesan + lampiran + event chat) dan
    // kembalikan riwayat kosong; respons kosong tetap dikembalikan
    // walau penghapusan fisik gagal (privasi tidak menunggu DB).
    let retention = chatRetentionState({ status: order.status });
    if (isChatRetentionStatus(order.status)) {
      const endedAt = await resolveChatEndedAt(query, id, order.status, order.updated_at);
      retention = chatRetentionState({ status: order.status, endedAt });
      if (retention.chat_deleted) {
        await purgeOrderChat(query, id).catch((err) =>
          console.error("[tinulung] gagal menghapus chat kedaluwarsa order", id, err.message),
        );
        return ok({
          order_id: id,
          chat_closed: true,
          chat_deleted: true,
          completed_at: retention.completed_at,
          cancelled_at: retention.cancelled_at,
          chat_delete_at: retention.chat_delete_at,
          realtime: realtimeEnabled() ? "pusher" : "polling",
          realtime_note: realtimeEnabled()
            ? serverErr(lang, "srv.chat.realtime_on")
            : serverErr(lang, "srv.chat.realtime_off"),
          messages: [],
          has_more: false,
          next_before: null,
          pagination: pageMeta(page, limit, 0),
        });
      }
    }
    // Pesan yang ditujukan ke pembaca ditandai sudah dibaca — supaya
    // jumlah belum dibaca di daftar Pesan driver bisa berkurang.
    await query(
      `UPDATE tinulung_chat_messages SET is_read = true
        WHERE order_id = $1 AND receiver_id = $2 AND is_read = false`,
      [id, sender.id],
    );
    const totalRes = await query(
      `SELECT COUNT(*)::int AS total FROM tinulung_chat_messages
        WHERE order_id = $1${since ? " AND created_at > $2" : ""}`,
      since ? [id, since] : [id],
    );
    let rows;
    let hasMore = false;
    if (since) {
      // Polling pesan baru: lama→baru sejak kursor, seperti dulu.
      ({ rows } = await query(
        `SELECT ${CHAT_MESSAGE_COLUMNS}
           FROM tinulung_chat_messages
          WHERE order_id = $1 AND created_at > $2
          ORDER BY created_at ASC, id ASC
          LIMIT $3`,
        [id, since, limit],
      ));
    } else {
      // Riwayat: ambil limit+1 pesan TERBARU sebelum kursor (atau
      // terbaru keseluruhan), lalu balik jadi lama→baru. Baris
      // ke-(limit+1) hanya penanda masih ada yang lebih lama.
      const cursorClause = before
        ? beforeId
          ? " AND (created_at, id) < ($2::timestamptz, $3::uuid)"
          : " AND created_at < $2::timestamptz"
        : "";
      const listParams = before
        ? beforeId
          ? [id, before, beforeId, limit + 1]
          : [id, before, limit + 1]
        : [id, limit + 1];
      const limitPlaceholder = `$${listParams.length}`;
      const res = await query(
        `SELECT ${CHAT_MESSAGE_COLUMNS}
           FROM tinulung_chat_messages
          WHERE order_id = $1${cursorClause}
          ORDER BY created_at DESC, id DESC
          LIMIT ${limitPlaceholder}`,
        listParams,
      );
      hasMore = res.rows.length > limit;
      rows = res.rows.slice(0, limit).reverse();
    }
    const oldest = rows[0] || null;
    return ok({
      order_id: id,
      chat_closed: chatClosed,
      chat_deleted: false,
      completed_at: retention.completed_at,
      cancelled_at: retention.cancelled_at,
      chat_delete_at: retention.chat_delete_at,
      realtime: realtimeEnabled() ? "pusher" : "polling",
      realtime_note: realtimeEnabled()
        ? serverErr(lang, "srv.chat.realtime_on")
        : serverErr(lang, "srv.chat.realtime_off"),
      messages: rows.map((r) => serializeChatMessage(r, id)),
      has_more: hasMore,
      next_before:
        hasMore && oldest
          ? {
              created_at:
                oldest.created_at instanceof Date
                  ? oldest.created_at.toISOString()
                  : oldest.created_at,
              id: oldest.id,
            }
          : null,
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
  try {
    const authz = await authorize(request, id, lang);
    if (authz.error) return authz.error;
    const { order, sender } = authz;
    if (!CHAT_ACTIVE_STATUSES.includes(order.status)) {
      return fail(serverErr(lang, "srv.chat.closed", { statuses: CHAT_ACTIVE_STATUSES.join("/"), status: order.status }), 409, "CHAT_CLOSED");
    }
    // Baru baca isi body setelah otorisasi (pola route foto): JSON
    // untuk teks saja, multipart untuk teks + lampiran / lampiran saja.
    const contentType = request.headers.get("content-type") || "";
    const isMultipart = contentType.includes("multipart/form-data");
    let message = "";
    let file = null;
    if (isMultipart) {
      if (declaredBodyTooLarge(request.headers)) {
        return fail(serverErrForMessage(lang, "File terlalu besar (maks 5 MB)."), 413, "INVALID_FILE");
      }
      let form;
      try {
        form = await request.formData();
      } catch {
        return fail(serverErr(lang, "srv.chat.empty_message"), 400, "INVALID_BODY");
      }
      message = String(form.get("message") ?? "").trim();
      const f = form.get("file");
      if (f && typeof f !== "string" && typeof f.arrayBuffer === "function") file = f;
    } else {
      const body = await readJson(request);
      message = String(body.message ?? "").trim();
    }
    if (message.length > 2000) return fail(serverErr(lang, "srv.chat.message_too_long"), 400, "INVALID_BODY");
    if (!message && !file) return fail(serverErr(lang, "srv.chat.empty_message"), 400, "INVALID_BODY");
    // MODERASI (Andrea, 11 Des 2026): nomor telepon dalam format apa
    // pun + kata terlarang (rasis/kata kotor/pelecehan) TIDAK BOLEH
    // terkirim — dicek SEBELUM insert dan sebelum file disimpan,
    // jadi pesan yang melanggar tidak pernah tersimpan. Berlaku untuk
    // teks dan caption lampiran; isi file sendiri tidak bisa diperiksa
    // otomatis (tidak ada layanan moderasi eksternal).
    if (message) {
      const mod = moderateChatMessage(message);
      if (!mod.ok) {
        const code = mod.reason === "phone" ? "MODERATION_PHONE" : "MODERATION_CONTENT";
        const key = mod.reason === "phone" ? "srv.chat.blocked_phone" : "srv.chat.blocked_content";
        return fail(serverErr(lang, key), 400, code);
      }
    }
    // Validasi lampiran sebelum menyentuh DB (jenis + ukuran).
    let attachmentMeta = null;
    let buffer = null;
    if (file) {
      // Nama file ikut dimoderasi (nomor HP/kata terlarang sebagai
      // nama file tampil ke lawan bicara; audit 12 Des 2026).
      const nameMod = moderateChatFileName(file.name);
      if (!nameMod.ok) {
        const code = nameMod.reason === "phone" ? "MODERATION_PHONE" : "MODERATION_CONTENT";
        const key = nameMod.reason === "phone" ? "srv.chat.blocked_phone" : "srv.chat.blocked_content";
        return fail(serverErr(lang, key), 400, code);
      }
      const preCheck = validateChatAttachmentFile({
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
      });
      if (!preCheck.ok) return fail(serverErrForMessage(lang, preCheck.error), 400, "INVALID_FILE");
      // Magic bytes isi + buang EXIF GPS (audit 12 Des 2026).
      const rawBuffer = Buffer.from(await file.arrayBuffer());
      const check = validateChatAttachmentFile({
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: rawBuffer.length,
        buffer: rawBuffer,
      });
      if (!check.ok) return fail(serverErrForMessage(lang, check.error), 400, "INVALID_FILE");
      const mimeType = check.detectedMime || file.type;
      buffer = stripImageMetadata(rawBuffer, mimeType);
      attachmentMeta = {
        type: mimeType.startsWith("image/") ? "image" : "file",
        name: safeFileName(file.name),
        mime: mimeType,
        size: buffer.length,
      };
    }
    const receiverId = sender.role === "CUSTOMER" ? order.driver_id : order.customer_id;
    const saved = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO tinulung_chat_messages
           (order_id, sender_id, sender_role, receiver_id, message, is_read,
            attachment_type, attachment_name, attachment_mime, attachment_size_bytes)
         VALUES ($1,$2,$3,$4,$5,false,$6,$7,$8,$9)
         RETURNING ${CHAT_MESSAGE_COLUMNS}`,
        [
          id,
          sender.id,
          sender.role,
          receiverId,
          message,
          attachmentMeta?.type ?? null,
          attachmentMeta?.name ?? null,
          attachmentMeta?.mime ?? null,
          attachmentMeta?.size ?? null,
        ],
      );
      if (file && buffer) {
        await saveChatAttachmentFile(client, {
          messageId: rows[0].id,
          fileName: attachmentMeta.name,
          mimeType: attachmentMeta.mime,
          buffer,
        });
      }
      return rows[0];
    });
    const serialized = serializeChatMessage(saved, id);
    // Teruskan ke lawan bicara lewat realtime (best-effort; pesan sudah
    // tersimpan — publish gagal tidak membuat kirim gagal).
    await publishOrderEvent({
      orderId: id,
      event: "chat:message",
      payload: { message: serialized },
    });
    return ok({ message: serialized }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
