// Retensi chat driver–customer + pesan otomatis driver sampai
// (keputusan Andrea 11 Des 2026 19:35–19:37 WIB, Paket D).
//
// ATURAN: pesan chat satu order terhapus PERMANEN 24 jam setelah order
// COMPLETED — termasuk lampirannya dan kartu percakapannya hilang dari
// daftar Pesan (driver maupun customer; nama lawan bicara tidak
// terlihat lagi). Sejak paket bug sedang T Driver poin 6 (12 Des
// 2026) order CANCELLED diperlakukan SAMA: 24 jam sesudah batal,
// pesan + lampiran + kartu percakapan kedua pihak terhapus. Order
// aktif tidak diubah perilakunya.
//
// TANPA MIGRASI: waktu selesai/batal diambil dari
// tinulung_order_state_logs (baris to_status='COMPLETED'/'CANCELLED'
// paling awal — trigger DB dan writeStateLog aplikasi sama-sama
// menulis baris, jadi MIN(created_at) adalah momen transisi
// sebenarnya). Bila log tidak ada (order lama), fallback updated_at
// order. tinulung_orders memang tidak punya kolom completed_at.
//
// PENEGAKAN MALAS (lazy): tidak ada cron baru. Setiap jalur baca chat
// (daftar Pesan driver, daftar chat customer, GET chat order, polling
// /events, unduh lampiran) memeriksa batas 24 jam; bila lewat, baris
// pesan + file lampiran + event realtime chat:message order itu
// dihapus permanen saat itu juga dan respons tidak menampilkan apa pun
// dari percakapan tersebut. Penghapusan idempoten (DELETE berulang =
// tidak ada baris, tidak error). Karena barisnya hilang, penghapusan
// berlaku untuk driver DAN customer sekaligus.
//
// Modul ini murni di bagian hitungannya (bisa diuji node tanpa DB);
// fungsi DB menerima queryFn (text, params) => Promise<{rows}> supaya
// bisa dipakai route (query pool) maupun di dalam transaksi (client).

export const CHAT_RETENTION_MS = 24 * 60 * 60 * 1000;

// Pesan otomatis saat driver tiba di titik jemput (transisi
// ASSIGNED -> ARRIVED). Teks persis keputusan Andrea; lolos moderasi
// chat secara alami (tanpa nomor telepon / kata terlarang).
export const ARRIVED_AUTO_MESSAGE = "Saya sudah sampai di titik jemput.";

function toTime(value) {
  if (value == null) return null;
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

// Status akhir order yang chat-nya ikut retensi 24 jam.
export const CHAT_RETENTION_STATUSES = ["COMPLETED", "CANCELLED"];

export function isChatRetentionStatus(status) {
  return CHAT_RETENTION_STATUSES.includes(status);
}

// Batas hapus (epoch ms) dari waktu berakhir (selesai/batal); null
// bila waktu itu tidak diketahui / tidak valid.
export function chatDeleteAtMs(endedAt) {
  const t = toTime(endedAt);
  return t == null ? null : t + CHAT_RETENTION_MS;
}

// Keadaan retensi chat satu order.
//   status       : status order saat ini
//   endedAt      : waktu order berakhir (COMPLETED/CANCELLED, Date/ISO)
//   completedAt  : alias lama endedAt khusus COMPLETED (kompat)
//   cancelledAt  : alias endedAt khusus CANCELLED
//   now          : waktu sekarang (Date/ISO/epoch), default sekarang
// Hasil:
//   completed_at   ISO waktu selesai (hanya order COMPLETED; selain itu null)
//   cancelled_at   ISO waktu batal (hanya order CANCELLED; selain itu null)
//   chat_delete_at ISO batas hapus (COMPLETED/CANCELLED; selain itu null)
//   chat_deleted   true bila batas 24 jam sudah lewat (pas di batas =
//                  sudah terhapus: "24 jam setelah selesai/batal")
//   remaining_ms   sisa waktu sebelum terhapus (0 bila sudah lewat;
//                  null bila tidak berlaku, mis. order aktif)
// Order berakhir tanpa waktu berakhir yang valid: semua null dan
// chat_deleted false — jangan menghapus berdasarkan tebakan;
// pemanggil wajib menyediakan fallback updated_at order (lihat
// resolveChatEndedAt).
export function chatRetentionState({ status, endedAt = null, completedAt = null, cancelledAt = null, now = new Date() } = {}) {
  const inactive = {
    completed_at: null,
    cancelled_at: null,
    chat_delete_at: null,
    chat_deleted: false,
    remaining_ms: null,
  };
  if (!isChatRetentionStatus(status)) return inactive;
  const endedMs = toTime(endedAt ?? (status === "COMPLETED" ? completedAt : cancelledAt));
  if (endedMs == null) return inactive;
  const deleteMs = endedMs + CHAT_RETENTION_MS;
  const nowMs = toTime(now) ?? Date.now();
  const deleted = nowMs >= deleteMs;
  const endedIso = new Date(endedMs).toISOString();
  return {
    completed_at: status === "COMPLETED" ? endedIso : null,
    cancelled_at: status === "CANCELLED" ? endedIso : null,
    chat_delete_at: new Date(deleteMs).toISOString(),
    chat_deleted: deleted,
    remaining_ms: deleted ? 0 : deleteMs - nowMs,
  };
}

// Keputusan kirim pesan otomatis "sudah sampai": hanya pada transisi
// ASSIGNED -> ARRIVED dan hanya bila pesan otomatis yang sama belum
// pernah terkirim untuk order itu (idempoten terhadap retry/transisi
// ulang). existingAutoCount = jumlah pesan DRIVER berteks persis
// ARRIVED_AUTO_MESSAGE yang sudah ada untuk order tersebut.
export function shouldSendArrivedAutoMessage({ fromStatus, toStatus, existingAutoCount = 0 } = {}) {
  return (
    fromStatus === "ASSIGNED" &&
    toStatus === "ARRIVED" &&
    !(Number(existingAutoCount) > 0)
  );
}

// Fragmen SQL waktu selesai untuk order beralias `o`: baris log
// COMPLETED paling awal (trigger + log manual aplikasi menulis dua
// baris nyaris bersamaan), fallback updated_at order.
export const ORDER_COMPLETED_AT_SQL = `COALESCE(
  (SELECT MIN(l.created_at) FROM tinulung_order_state_logs l
    WHERE l.order_id = o.id AND l.to_status = 'COMPLETED'),
  o.updated_at
)`;

// Fragmen SQL waktu batal untuk order beralias `o`: pola yang sama —
// baris log CANCELLED paling awal, fallback updated_at order.
export const ORDER_CANCELLED_AT_SQL = `COALESCE(
  (SELECT MIN(l.created_at) FROM tinulung_order_state_logs l
    WHERE l.order_id = o.id AND l.to_status = 'CANCELLED'),
  o.updated_at
)`;

// Fragmen SQL waktu berakhir (selesai/batal) order beralias `o`;
// NULL untuk order aktif.
export const ORDER_CHAT_ENDED_AT_SQL = `CASE
  WHEN o.status = 'COMPLETED' THEN ${ORDER_COMPLETED_AT_SQL}
  WHEN o.status = 'CANCELLED' THEN ${ORDER_CANCELLED_AT_SQL}
END`;

// Fragmen SQL: chat order beralias `o` sudah melewati batas 24 jam
// (order COMPLETED maupun CANCELLED; order aktif tidak pernah cocok).
export const ORDER_CHAT_EXPIRED_SQL = `(
  o.status IN ('COMPLETED', 'CANCELLED')
  AND ${ORDER_CHAT_ENDED_AT_SQL} <= now() - interval '24 hours'
)`;

// Waktu berakhir satu order dari state logs (to_status mengikuti
// status akhir order), fallback updated_at yang diberikan pemanggil
// (baris order yang sudah dibaca). Status bukan COMPLETED/CANCELLED
// -> null tanpa query. Mengembalikan Date/ISO apa adanya dari DB,
// atau fallback, atau null.
export async function resolveChatEndedAt(queryFn, orderId, status, fallbackUpdatedAt = null) {
  if (!isChatRetentionStatus(status)) return null;
  const { rows } = await queryFn(
    `SELECT MIN(created_at) AS ended_at
       FROM tinulung_order_state_logs
      WHERE order_id = $1 AND to_status = $2`,
    [orderId, status],
  );
  return rows[0]?.ended_at ?? fallbackUpdatedAt ?? null;
}

// Kompat pemanggil lama: waktu selesai order COMPLETED.
export async function resolveCompletedAt(queryFn, orderId, fallbackUpdatedAt = null) {
  return resolveChatEndedAt(queryFn, orderId, "COMPLETED", fallbackUpdatedAt);
}

// Hapus permanen seluruh chat satu order: file lampiran (bytea),
// event realtime chat:message (payload-nya memuat isi pesan — tanpa
// ini polling /events masih membocorkan chat yang sudah "terhapus"),
// lalu baris pesannya. Idempoten. Tabel lampiran (migrasi 020) /
// outbox (migrasi 003) yang belum ada (42P01) dilewati — pesan tetap
// dihapus. Mengembalikan jumlah baris terhapus per tabel.
export async function purgeOrderChat(queryFn, orderId) {
  const counts = { attachment_files: 0, realtime_events: 0, messages: 0 };
  try {
    const res = await queryFn(
      `DELETE FROM tinulung_chat_attachment_files
        WHERE message_id IN (
          SELECT id FROM tinulung_chat_messages WHERE order_id = $1
        )`,
      [orderId],
    );
    counts.attachment_files = res.rowCount ?? 0;
  } catch (err) {
    if (err.code !== "42P01") throw err;
  }
  try {
    const res = await queryFn(
      `DELETE FROM tinulung_realtime_events
        WHERE order_id = $1 AND event = 'chat:message'`,
      [orderId],
    );
    counts.realtime_events = res.rowCount ?? 0;
  } catch (err) {
    if (err.code !== "42P01") throw err;
  }
  const res = await queryFn(
    "DELETE FROM tinulung_chat_messages WHERE order_id = $1",
    [orderId],
  );
  counts.messages = res.rowCount ?? 0;
  return counts;
}

// Penegakan malas untuk daftar percakapan: cari order COMPLETED/
// CANCELLED milik
// driver/customer ini yang chat-nya sudah lewat 24 jam DAN masih punya
// baris pesan, lalu hapus permanen. Dibatasi per panggilan supaya
// daftar Pesan tidak menanggung penghapusan massal sekaligus; sisa
// berikutnya terhapus pada pembacaan berikutnya (dan selama belum
// terhapus pun saringan SQL di route menyembunyikannya dari respons).
// Kegagalan satu order tidak menghentikan yang lain; pemanggil tetap
// menyaring responsnya, jadi privasi tidak bergantung pada suksesnya
// penghapusan fisik di panggilan ini.
export async function purgeExpiredChats(queryFn, { driverId = null, customerId = null, limit = 100 } = {}) {
  const ownerColumn = driverId ? "o.driver_id" : "o.customer_id";
  const ownerId = driverId ?? customerId;
  if (!ownerId) return { purged_order_ids: [] };
  const { rows } = await queryFn(
    `SELECT o.id
       FROM tinulung_orders o
      WHERE ${ownerColumn} = $1
        AND ${ORDER_CHAT_EXPIRED_SQL}
        AND EXISTS (
          SELECT 1 FROM tinulung_chat_messages m WHERE m.order_id = o.id
        )
      ORDER BY ${ORDER_CHAT_ENDED_AT_SQL} ASC
      LIMIT $2`,
    [ownerId, limit],
  );
  const purged = [];
  for (const row of rows) {
    try {
      await purgeOrderChat(queryFn, row.id);
      purged.push(row.id);
    } catch (err) {
      console.error("[tinulung] gagal menghapus chat kedaluwarsa order", row.id, err.message);
    }
  }
  return { purged_order_ids: purged };
}

// Label sisa waktu retensi untuk UI (dipindah dari OrderChat.jsx,
// performa 12 Des 2026, supaya dashboard driver bisa memakai label
// pill daftar Pesan tanpa menarik seluruh komponen chat ke bundle
// awal; OrderChat sendiri dimuat dinamis saat chat dibuka).

// Sisa waktu sebelum chat terhapus, dari chat_delete_at server.
// Mengembalikan {h, m} atau null bila tidak ada/sudah lewat.
export function chatDeleteRemaining(deleteAt, now = Date.now()) {
  if (!deleteAt) return null;
  const ms = new Date(deleteAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalMin = Math.ceil(ms / 60000);
  return { h: Math.floor(totalMin / 60), m: totalMin % 60 };
}

// Label pill daftar Pesan: "Terhapus dalam X jam Y menit".
export function chatDeleteLabel(deleteAt, td, now = Date.now()) {
  const r = chatDeleteRemaining(deleteAt, now);
  if (!r) return null;
  return r.h > 0 ? td("drv.chat.deleteIn", r) : td("drv.chat.deleteInMin", r);
}
