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
import { purgeExpiredChats } from "../../../../../lib/tinulung-chat-retention.js";
import {
  DRIVER_CHATS_SQL,
  serializeDriverChatRow,
} from "../../../../../lib/tinulung-driver-chats.js";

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
    const { rows } = await query(DRIVER_CHATS_SQL, [driver.id]);
    const now = new Date();
    return ok({ chats: rows.map((r) => serializeDriverChatRow(r, now)) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
