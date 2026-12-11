// Retensi chat driver–customer + pesan otomatis driver sampai
// (keputusan Andrea 11 Des 2026 19:35–19:37 WIB, Paket D).
//
// ATURAN: pesan chat satu order terhapus PERMANEN 24 jam setelah order
// COMPLETED — termasuk lampirannya dan kartu percakapannya hilang dari
// daftar Pesan (driver maupun customer; nama lawan bicara tidak
// terlihat lagi). Order aktif / CANCELLED tidak diubah perilakunya.
//
// TANPA MIGRASI: waktu selesai diambil dari tinulung_order_state_logs
// (baris to_status='COMPLETED' paling awal — trigger DB dan
// writeStateLog aplikasi sama-sama menulis baris, jadi MIN(created_at)
// adalah momen transisi sebenarnya). Bila log tidak ada (order lama),
// fallback updated_at order. tinulung_orders memang tidak punya kolom
// completed_at.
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

// Batas hapus (epoch ms) dari waktu selesai; null bila waktu selesai
// tidak diketahui / tidak valid.
export function chatDeleteAtMs(completedAt) {
  const t = toTime(completedAt);
  return t == null ? null : t + CHAT_RETENTION_MS;
}

// Keadaan retensi chat satu order.
//   status       : status order saat ini
//   completedAt  : waktu COMPLETED (Date/ISO) atau null
//   now          : waktu sekarang (Date/ISO/epoch), default sekarang
// Hasil:
//   completed_at   ISO waktu selesai (hanya order COMPLETED; selain itu null)
//   chat_delete_at ISO batas hapus (hanya order COMPLETED; selain itu null)
//   chat_deleted   true bila batas 24 jam sudah lewat (pas di batas =
//                  sudah terhapus: "24 jam setelah selesai")
//   remaining_ms   sisa waktu sebelum terhapus (0 bila sudah lewat;
//                  null bila tidak berlaku, mis. order aktif/batal)
// Order COMPLETED tanpa waktu selesai yang valid: completed_at /
// chat_delete_at null dan chat_deleted false — jangan menghapus
// berdasarkan tebakan; pemanggil wajib menyediakan fallback
// updated_at order (lihat resolveCompletedAt).
export function chatRetentionState({ status, completedAt = null, now = new Date() } = {}) {
  const inactive = {
    completed_at: null,
    chat_delete_at: null,
    chat_deleted: false,
    remaining_ms: null,
  };
  if (status !== "COMPLETED") return inactive;
  const completedMs = toTime(completedAt);
  if (completedMs == null) return inactive;
  const deleteMs = completedMs + CHAT_RETENTION_MS;
  const nowMs = toTime(now) ?? Date.now();
  const deleted = nowMs >= deleteMs;
  return {
    completed_at: new Date(completedMs).toISOString(),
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

// Fragmen SQL: chat order beralias `o` sudah melewati batas 24 jam
// (hanya order COMPLETED; order batal/aktif tidak pernah cocok).
export const ORDER_CHAT_EXPIRED_SQL = `(
  o.status = 'COMPLETED'
  AND ${ORDER_COMPLETED_AT_SQL} <= now() - interval '24 hours'
)`;

// Waktu selesai satu order dari state logs, fallback updated_at yang
// diberikan pemanggil (baris order yang sudah dibaca). Mengembalikan
// Date/ISO apa adanya dari DB, atau fallback, atau null.
export async function resolveCompletedAt(queryFn, orderId, fallbackUpdatedAt = null) {
  const { rows } = await queryFn(
    `SELECT MIN(created_at) AS completed_at
       FROM tinulung_order_state_logs
      WHERE order_id = $1 AND to_status = 'COMPLETED'`,
    [orderId],
  );
  return rows[0]?.completed_at ?? fallbackUpdatedAt ?? null;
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

// Penegakan malas untuk daftar percakapan: cari order COMPLETED milik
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
      ORDER BY ${ORDER_COMPLETED_AT_SQL} ASC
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
