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
