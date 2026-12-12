// Logika murni UI portal merchant (perbaikan bug prioritas audit
// 12 Des 2026). Dipisah dari komponen supaya bisa diuji node tanpa
// browser: jendela respons order terjadwal, hitungan badge order
// yang benar-benar bisa direspons, token urutan muat data (anti
// data basi menimpa data baru), dan guard sinkron anti klik ganda.

// Keadaan respons satu order pending dari sisi UI.
// Server mengirim can_respond + respond_opens_at; order lama tanpa
// field itu diturunkan dari scheduled_at (jendela dibuka 30 menit
// sebelum jadwal, sama seperti aturan server).
export const RESPOND_WINDOW_MS = 30 * 60 * 1000;

export function orderRespondState(order, nowMs = Date.now()) {
  if (!order) return { canRespond: false, opensAtMs: null, scheduled: false };
  const opensMs = order.respond_opens_at
    ? new Date(order.respond_opens_at).getTime()
    : NaN;
  const scheduledMs = order.scheduled_at
    ? new Date(order.scheduled_at).getTime()
    : NaN;
  const scheduled = Number.isFinite(scheduledMs) && scheduledMs > nowMs;
  if (typeof order.can_respond === "boolean") {
    // can_respond dari server adalah potret saat respons daftar
    // dibuat; bila jendela sudah terbuka sesudahnya (now melewati
    // respond_opens_at), UI boleh mengaktifkan tombol tanpa
    // menunggu polling berikutnya. Server tetap penentu akhir.
    const openedByTime =
      Number.isFinite(opensMs) && nowMs >= opensMs;
    return {
      canRespond: order.can_respond || openedByTime,
      opensAtMs: Number.isFinite(opensMs) ? opensMs : null,
      scheduled,
    };
  }
  if (Number.isFinite(opensMs)) {
    return { canRespond: nowMs >= opensMs, opensAtMs: opensMs, scheduled };
  }
  if (Number.isFinite(scheduledMs)) {
    const opens = scheduledMs - RESPOND_WINDOW_MS;
    return { canRespond: nowMs >= opens, opensAtMs: opens, scheduled };
  }
  return { canRespond: true, opensAtMs: null, scheduled: false };
}

// Badge order masuk hanya menghitung order yang SUDAH bisa
// direspons — order terjadwal besok tidak boleh tampil mendesak.
export function actionablePendingCount(pending, nowMs = Date.now()) {
  if (!Array.isArray(pending)) return 0;
  return pending.filter((o) => orderRespondState(o, nowMs).canRespond).length;
}

export function actionablePendingOrders(pending, nowMs = Date.now()) {
  if (!Array.isArray(pending)) return [];
  return pending.filter((o) => orderRespondState(o, nowMs).canRespond);
}

// Token urutan muat: tiap load mengambil nomor; hanya load dengan
// nomor terakhir yang boleh menulis state. Load lama yang selesai
// belakangan (outlet/rentang sudah berganti) dibuang.
export function createLoadSeq() {
  let current = 0;
  return {
    next() {
      current += 1;
      return current;
    },
    isCurrent(token) {
      return token === current;
    },
    invalidate() {
      current += 1;
    },
  };
}

// Guard sinkron anti klik ganda: state React belum tentu ter-render
// saat ketukan kedua masuk pada tick yang sama, ref berubah seketika.
export function createSyncGuard() {
  let locked = false;
  return {
    tryLock() {
      if (locked) return false;
      locked = true;
      return true;
    },
    unlock() {
      locked = false;
    },
    get locked() {
      return locked;
    },
  };
}

// "Sampai besok 08.00" tutup sementara (bug sisa B): besok menurut
// Asia/Jakarta, BUKAN zona perangkat — HP di zona lain tidak boleh
// menggeser jam buka lagi. Asia/Jakarta = UTC+7 tanpa DST, jadi
// 08.00 WIB besok = 01.00 UTC pada tanggal Jakarta besok.
export function jakartaTomorrow8am(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const ambil = (type) => Number(parts.find((p) => p.type === type)?.value);
  return new Date(
    Date.UTC(ambil("year"), ambil("month") - 1, ambil("day") + 1, 1, 0, 0, 0),
  );
}

// Aksi saklar dashboard (bug sisa B): saklar mencerminkan status
// EFEKTIF server (buka/alasan), bukan is_open mentah — saklar tidak
// boleh hijau saat tutup sementara/di luar jam/libur. Mengembalikan
// aksi yang harus dijalankan UI saat saklar diketuk:
//   "close"        efektif buka -> konfirmasi lalu is_open=false
//   "open"         tutup karena saklar -> is_open=true
//   "cancel-temp"  tutup sementara + MANAGER/OWNER -> batalkan tutup
//                  sementara sekalian is_open=true
//   "temp-locked"  tutup sementara tapi peran STAFF (server menolak
//                  ubah tutup_sementara_* untuk STAFF)
//   "prepare"      tutup karena alasan lain (di luar jam/libur/belum
//                  lengkap/belum disetujui) dan is_open masih false:
//                  nyalakan saklar, warung tetap tutup sampai
//                  alasannya lewat
//   "explain"      alasan lain dan is_open sudah true: tidak ada
//                  yang bisa diubah saklar, jelaskan alasannya
export function merchantSwitchAction({ isOpenNow, alasan, isOpen, canManageShop }) {
  if (isOpenNow) return "close";
  const reason = String(alasan || "").toUpperCase();
  if (reason === "SAKLAR_TUTUP") return "open";
  if (reason === "TUTUP_SEMENTARA") {
    return canManageShop ? "cancel-temp" : "temp-locked";
  }
  return isOpen ? "explain" : "prepare";
}
