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

// ---------- validasi klien form merchant (bug sisa C, 12 Des 2026) ----------
// Selaras batas server (validateMerchantRegistration /
// validateMerchantUpdate / validateBranchInput / validateMenuInput
// di tinulung-merchant.js + tinulung-merchant-access.js), dengan
// aturan wajar yang lebih ketat untuk HP + rekening sesuai audit:
// HP Indonesia 08 + total 10-15 digit, rekening digit saja 8-20.
// Server tetap penentu akhir; ini hanya mencegah kiriman yang pasti
// ditolak / OTP terbuang untuk data yang tidak akan lolos.

// Normalisasi nama identitas — SALINAN persis normalizeIdentityName
// server (tinulung-merchant.js tidak bisa diimpor klien karena
// menarik tinulung-db). Bila aturan server berubah, ubah keduanya.
export function normalizeIdentityName(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function accountHolderMatchesKtp(ownerName, accountHolder) {
  const a = normalizeIdentityName(ownerName);
  const b = normalizeIdentityName(accountHolder);
  return a !== "" && a === b;
}

// Bentuk lokal 08… dari isian +62…/62…/08… (spasi/strip/titik/
// kurung diabaikan). null bila ada karakter lain atau awalan asing.
export function localMobileDigits(value) {
  const raw = String(value ?? "").trim().replace(/[\s\-().]/g, "");
  if (!/^\+?\d+$/.test(raw)) return null;
  if (raw.startsWith("+62")) return `0${raw.slice(3)}`;
  if (raw.startsWith("62")) return `0${raw.slice(2)}`;
  if (raw.startsWith("08")) return raw;
  return null;
}

// HP Indonesia wajar: diawali 08, total 10-15 digit.
export function isValidIndonesianMobile(value) {
  const local = localMobileDigits(value);
  return local != null && /^08\d{8,13}$/.test(local);
}

// Telepon warung (tampil, bukan login): HP seperti di atas ATAU
// telepon rumah berkode area (02x/03x/…/09x, total 9-15 digit) —
// server cleanTelepon menerima keduanya.
export function isValidShopPhone(value) {
  if (isValidIndonesianMobile(value)) return true;
  const digits = String(value ?? "").trim().replace(/[\s\-().]/g, "");
  return /^0[2-79]\d{7,13}$/.test(digits);
}

// Nomor rekening: digit saja (spasi/strip pemisah boleh), 8-20 digit.
export function accountDigits(value) {
  const raw = String(value ?? "").trim();
  if (!/^[\d\s-]+$/.test(raw)) return null;
  return raw.replace(/[\s-]/g, "");
}

export function isValidAccountNumber(value) {
  const digits = accountDigits(value);
  return digits != null && /^\d{8,20}$/.test(digits);
}

// Bank umum Indonesia untuk daftar pilihan; di luar ini pemilik
// memilih "Lainnya" dan mengetik nama banknya (divalidasi di bawah).
export const MERCHANT_BANKS = [
  "BCA",
  "BRI",
  "BNI",
  "Bank Mandiri",
  "BSI",
  "CIMB Niaga",
  "Danamon",
  "Permata Bank",
  "OCBC",
  "Panin Bank",
  "Maybank",
  "BTN",
  "Bank Jago",
  "SeaBank",
  "blu by BCA Digital",
  "Bank Mega",
  "Bank Muamalat",
  "BJB",
  "Bank DKI",
  "Bank Jatim",
  "Bank Jateng",
];

// Nama bank bebas ("Lainnya"): 2-100 karakter, mulai huruf, hanya
// huruf/angka/spasi dan . & ' ( ) - — dan bukan kata "lainnya" itu
// sendiri (itu pilihan daftar, bukan nama bank).
export function isValidBankName(value) {
  const name = String(value ?? "").trim();
  if (name.length < 2 || name.length > 100) return false;
  if (/^(lainnya|other)$/i.test(name)) return false;
  return /^[\p{L}][\p{L}\p{N} .&'()-]*$/u.test(name);
}

// Batas menu server (validateMenuInput): nama wajib maks 120,
// harga bilangan bulat 0..Rp100 jt, kategori maks 60, deskripsi
// maks 1000, urutan bilangan bulat 0..9999 (kosong = 0).
export const MENU_HARGA_MAKS = 100_000_000;

export function validateMenuClient(form) {
  const errors = {};
  const nama = String(form?.nama ?? "").trim();
  if (!nama) errors.nama = "required";
  else if (nama.length > 120) errors.nama = "too_long";

  const hargaRaw = String(form?.harga ?? "").trim();
  if (!hargaRaw) errors.harga = "required";
  else if (!/^\d+$/.test(hargaRaw) || Number(hargaRaw) > MENU_HARGA_MAKS) {
    errors.harga = "invalid";
  }

  if (String(form?.kategori ?? "").trim().length > 60) {
    errors.kategori = "too_long";
  }
  if (String(form?.deskripsi ?? "").trim().length > 1000) {
    errors.deskripsi = "too_long";
  }

  const urutanRaw = String(form?.urutan ?? "").trim();
  if (urutanRaw && (!/^\d+$/.test(urutanRaw) || Number(urutanRaw) > 9999)) {
    errors.urutan = "invalid";
  }
  return errors;
}
