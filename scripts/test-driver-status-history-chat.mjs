// Uji lokal paket bug sedang T Driver poin 5–7 (12 Des 2026) —
// tanpa DB. Jalankan: node scripts/test-driver-status-history-chat.mjs
//   5. Status REJECTED/SUSPENDED: label bahasa (bukan enum mentah),
//      alasan admin hanya untuk pemilik/admin + hanya selama status
//      itu, mailto banding CS (subjek + TL-xxxx + nama), konfirmasi
//      unggah ulang dokumen wajib driver APPROVED.
//   6. Chat order CANCELLED terhapus 24 jam sesudah batal sama
//      seperti COMPLETED (waktu batal state logs, fallback
//      updated_at; pesan + lampiran + event + kartu kedua pihak).
//   7. Riwayat tidak mentok 20: meta offset/halaman jujur, gabung
//      halaman tanpa duplikat, label mutasi bukan enum mentah.
delete process.env.DATABASE_URL;

const status = await import("../app/lib/tinulung-driver-status.js");
const history = await import("../app/lib/tinulung-driver-history.js");
const retention = await import("../app/lib/tinulung-chat-retention.js");
const helpers = await import("../app/lib/tinulung-helpers.js");
const { driverDict } = await import("../app/lib/i18n/driver.js");
const { serializeDriverChatRow, DRIVER_CHATS_SQL } = await import(
  "../app/lib/tinulung-driver-chats.js"
);

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---------- 5. status driver ----------
cek("label REJECTED bahasa", driverDict.id[status.driverStatusLabelKey("REJECTED")], "Ditolak");
cek("label SUSPENDED bahasa", driverDict.id[status.driverStatusLabelKey("SUSPENDED")], "Ditangguhkan");
cek("label SUSPENDED en", driverDict.en[status.driverStatusLabelKey("SUSPENDED")], "Suspended");
cek("enum tak dikenal tidak mentah", status.driverStatusLabelKey("FOO_BAR"), "drv.docs.reg.unknown");
cek("status kosong tidak mentah", status.driverStatusLabelKey(null), "drv.docs.reg.unknown");
cek("banding hanya REJECTED/SUSPENDED",
  ["REJECTED", "SUSPENDED", "APPROVED", "PENDING"].map(status.isDriverAppealStatus),
  [true, true, false, false]);
cek("alasan dirapikan", status.normalizeDriverStatusReason("  Dokumen buram  "), "Dokumen buram");
cek("alasan kosong -> null", status.normalizeDriverStatusReason("   "), null);
cek("alasan bukan string -> null", status.normalizeDriverStatusReason(42), null);
cek("alasan dipotong maks", status.normalizeDriverStatusReason("x".repeat(600)).length, 500);

const mailto = status.buildDriverAppealMailto({
  subject: "Banding status driver TL-0007",
  body: "ID driver: TL-0007\nNama: Budi Santoso\nStatus: Ditangguhkan",
});
cek("mailto ke CS", mailto.startsWith("mailto:cs@tinulung.web.id?subject="), true);
cek("mailto berisi TL + nama ter-encode",
  mailto.includes("TL-0007") && decodeURIComponent(mailto).includes("Nama: Budi Santoso"),
  true);

cek("konfirmasi unggah ulang: APPROVED + wajib",
  status.needsApprovedReuploadConfirm({ driverStatus: "APPROVED", optional: false }), true);
cek("tanpa konfirmasi: APPROVED + opsional SKCK (status tidak turun)",
  status.needsApprovedReuploadConfirm({ driverStatus: "APPROVED", optional: true }), false);
cek("tanpa konfirmasi: belum APPROVED",
  status.needsApprovedReuploadConfirm({ driverStatus: "PENDING", optional: false }), false);
cek("tanpa konfirmasi: REJECTED unggah perbaikan",
  status.needsApprovedReuploadConfirm({ driverStatus: "REJECTED", optional: false }), false);

// serializeDriver: alasan hanya pemilik/admin + hanya REJECTED/SUSPENDED.
const rowSuspended = { id: "d1", status: "SUSPENDED", status_reason: "Laporan penumpang" };
cek("alasan tampil ke pemilik/admin",
  helpers.serializeDriver(rowSuspended, { selfOrAdmin: true }).status_reason,
  "Laporan penumpang");
cek("alasan TIDAK tampil ke pihak lain",
  helpers.serializeDriver(rowSuspended).status_reason, null);
cek("alasan basi tidak tampil sesudah APPROVED",
  helpers.serializeDriver(
    { id: "d1", status: "APPROVED", status_reason: "Laporan penumpang" },
    { selfOrAdmin: true },
  ).status_reason,
  null);

// Paritas i18n kunci baru poin 5–7.
const kunciBaru = [
  "drv.account.statusSuspendedNote", "drv.status.reason", "drv.status.appealNote",
  "drv.status.appealButton", "drv.status.appealSubject", "drv.status.appealBody",
  "drv.docs.reuploadApprovedConfirm", "drv.earn.loadMore", "drv.earn.loadingMore",
  "drv.earn.loadMoreFailed", "drv.earn.entriesTitle", "drv.earn.bonusEntriesTitle",
  "drv.earn.noEntries", "drv.earn.entry.payment", "drv.earn.entry.tip",
  "drv.earn.entry.topup", "drv.earn.entry.payout", "drv.earn.entry.cashCommission",
  "drv.earn.entry.refund", "drv.earn.entry.deduction", "drv.earn.entry.promo",
  "drv.earn.entry.other",
];
cek("paritas i18n id/en kunci baru",
  kunciBaru.every((k) => driverDict.id[k] && driverDict.en[k]), true);
cek("teks konfirmasi menyebut menunggu verifikasi + offline",
  /menunggu verifikasi/.test(driverDict.id["drv.docs.reuploadApprovedConfirm"]) &&
    /offline/.test(driverDict.id["drv.docs.reuploadApprovedConfirm"]),
  true);
cek("teks retensi chat menyebut batal",
  /dibatalkan/.test(driverDict.id["drv.chat.intro"]) &&
    /cancelled/.test(driverDict.en["drv.chat.deletedTitle"]),
  true);

// ---------- 6. retensi chat batal ----------
const batal = "2026-12-11T10:00:00.000Z";
const sebelumBatas = new Date(new Date(batal).getTime() + 23 * 3600e3);
const pasBatas = new Date(new Date(batal).getTime() + 24 * 3600e3);
const sesudahBatas = new Date(new Date(batal).getTime() + 25 * 3600e3);

let r = retention.chatRetentionState({ status: "CANCELLED", cancelledAt: batal, now: sebelumBatas });
cek("batal <24 jam: belum terhapus", r.chat_deleted, false);
cek("batal <24 jam: cancelled_at terisi", r.cancelled_at, batal);
cek("batal <24 jam: completed_at null", r.completed_at, null);
cek("batal <24 jam: batas = batal+24j", r.chat_delete_at, "2026-12-12T10:00:00.000Z");
cek("batal <24 jam: sisa 1 jam", r.remaining_ms, 3600e3);
r = retention.chatRetentionState({ status: "CANCELLED", endedAt: batal, now: pasBatas });
cek("batal pas 24 jam: terhapus", r.chat_deleted, true);
r = retention.chatRetentionState({ status: "CANCELLED", cancelledAt: batal, now: sesudahBatas });
cek("batal >24 jam: terhapus + sisa 0", [r.chat_deleted, r.remaining_ms], [true, 0]);
r = retention.chatRetentionState({ status: "COMPLETED", completedAt: batal, now: sesudahBatas });
cek("selesai >24 jam: tetap terhapus (perilaku lama)", [r.chat_deleted, r.completed_at], [true, batal]);
r = retention.chatRetentionState({ status: "IN_TRIP", endedAt: batal, now: sesudahBatas });
cek("order aktif: tidak terhapus", [r.chat_deleted, r.chat_delete_at], [false, null]);
r = retention.chatRetentionState({ status: "CANCELLED", now: sesudahBatas });
cek("batal tanpa waktu: tidak menebak hapus", [r.chat_deleted, r.cancelled_at], [false, null]);

cek("SQL kedaluwarsa mencakup CANCELLED",
  retention.ORDER_CHAT_EXPIRED_SQL.includes("'COMPLETED', 'CANCELLED'") &&
    retention.ORDER_CANCELLED_AT_SQL.includes("to_status = 'CANCELLED'") &&
    retention.ORDER_CANCELLED_AT_SQL.includes("o.updated_at"),
  true);
cek("SQL daftar chat driver menyaring kedaluwarsa + ended_at",
  DRIVER_CHATS_SQL.includes("NOT") && DRIVER_CHATS_SQL.includes("ended_at"), true);

// Kartu percakapan driver order batal membawa pill batas hapus.
const kartu = serializeDriverChatRow(
  { order_id: "o1", status: "CANCELLED", ended_at: batal, customer_name: "X" },
  sebelumBatas,
);
cek("kartu batal: cancelled_at + chat_delete_at",
  [kartu.cancelled_at, kartu.chat_delete_at], [batal, "2026-12-12T10:00:00.000Z"]);

// resolveChatEndedAt: state logs dulu, fallback updated_at.
const queries = [];
const fakeQuery = async (text, params) => {
  queries.push({ text, params });
  if (text.includes("tinulung_order_state_logs"))
    return { rows: [{ ended_at: params[1] === "CANCELLED" ? batal : null }] };
  return { rows: [] };
};
cek("waktu batal dari state logs",
  await retention.resolveChatEndedAt(fakeQuery, "o1", "CANCELLED", "2026-12-11T12:00:00Z"),
  batal);
cek("query log memakai to_status CANCELLED", queries[0].params, ["o1", "CANCELLED"]);
const fakeQueryKosong = async () => ({ rows: [{ ended_at: null }] });
cek("log kosong -> fallback updated_at",
  await retention.resolveChatEndedAt(fakeQueryKosong, "o1", "CANCELLED", "2026-12-11T12:00:00Z"),
  "2026-12-11T12:00:00Z");
cek("status aktif -> null tanpa query",
  await retention.resolveChatEndedAt(fakeQuery, "o1", "IN_TRIP", batal), null);

// purgeExpiredChats: order batal kedaluwarsa ikut dihapus permanen
// (lampiran + event + pesan) untuk pemilik mana pun yang membaca.
const dihapus = [];
const fakePurgeQuery = async (text, params) => {
  if (text.includes("SELECT o.id")) {
    cek("purge menyaring status berakhir", text.includes("'COMPLETED', 'CANCELLED'"), true);
    return { rows: [{ id: "order-batal" }] };
  }
  dihapus.push(text.replace(/\s+/g, " ").slice(0, 60));
  return { rowCount: 1, rows: [] };
};
const purge = await retention.purgeExpiredChats(fakePurgeQuery, { customerId: "c1" });
cek("purge order batal terhapus", purge.purged_order_ids, ["order-batal"]);
cek("purge menghapus lampiran+event+pesan", dihapus.length, 3);

// ---------- 7. riwayat tidak mentok 20 ----------
cek("gabung halaman tanpa duplikat",
  history.mergeHistoryByKey(
    [{ id: 3 }, { id: 2 }, { id: 1 }],
    [{ id: 1 }, { id: 0 }],
    "id",
  ).map((x) => x.id),
  [3, 2, 1, 0]);
cek("gabung order_id",
  history.mergeHistoryByKey([{ order_id: "a" }], [{ order_id: "a" }, { order_id: "b" }], "order_id")
    .map((x) => x.order_id),
  ["a", "b"]);
cek("meta offset masih ada",
  history.offsetHistoryHasMore({ has_more: true, next_offset: 20 }), true);
cek("meta offset habis",
  history.offsetHistoryHasMore({ has_more: false, next_offset: null }), false);
cek("meta hilang -> tombol tidak tampil", history.offsetHistoryHasMore(null), false);
cek("meta halaman masih ada",
  history.pageHistoryHasMore({ page: 1, total_pages: 3 }), true);
cek("meta halaman terakhir",
  history.pageHistoryHasMore({ page: 3, total_pages: 3 }), false);

// offsetLimit berawalan (server earnings): orders_/entries_/bonus_.
const params = new URLSearchParams("orders_offset=40&orders_limit=20&entries_offset=20&bonus_limit=500");
cek("orders_offset/limit terbaca",
  helpers.offsetLimit(params, { defaultLimit: 20, prefix: "orders" }),
  { offset: 40, limit: 20 });
cek("bonus_limit dibatasi 100",
  helpers.offsetLimit(params, { defaultLimit: 20, prefix: "bonus" }),
  { offset: 0, limit: 100 });
cek("meta jendela tengah jujur",
  helpers.offsetPageMeta(20, 20, 45, 20),
  { offset: 20, limit: 20, total: 45, returned: 20, truncated: true, has_more: true, next_offset: 40 });
cek("meta jendela terakhir habis",
  helpers.offsetPageMeta(40, 20, 45, 5).has_more, false);

cek("label mutasi dari ref_type",
  driverDict.id[history.ledgerEntryLabelKey({ ref_type: "TIP" })], "Tip penumpang");
cek("label mutasi tak dikenal tidak mentah",
  history.ledgerEntryLabelKey({ ref_type: "FOO" }), "drv.earn.entry.other");

console.log(gagal ? `\n${gagal} GAGAL` : "\nSemua OK");
process.exit(gagal ? 1 : 0);
