// Parsing nominal rupiah KETAT — satu modul bersama untuk UI driver
// (Top up Saldo + Tarik saldo) dan server (POST deposit-topup +
// POST payouts), supaya aturan yang dilihat driver persis sama
// dengan yang ditegakkan server. Modul MURNI (tanpa DB/React)
// supaya teruji node: scripts/test-driver-money-amount.mjs.
//
// Aturan (keputusan paket bug sedang T Driver, 12 Des 2026):
//   - Nominal adalah rupiah BULAT. Diterima persis dua bentuk string:
//       1. digit polos tanpa pemisah: "25000", "1000000"
//       2. pemisah ribuan titik ala Indonesia yang TIDAK ambigu:
//          kelompok pertama 1–3 digit, tiap kelompok berikutnya
//          persis 3 digit: "25.000", "1.000.000", "10.000"
//     Spasi di ujung string ditoleransi (trim); spasi di tengah tidak.
//   - DITOLAK (tidak pernah diam-diam diubah jadi angka lain):
//     desimal/koma sen "10000.5", "10000,50", "25.00", "25.0000",
//     negatif/tanda "+50000"/"-50000", notasi ilmiah "1e5",
//     huruf/simbol "25rb", "Rp25.000", "25 000", pemisah koma
//     "25,000", nol di depan "025000", string kosong.
//     (Perilaku lama UI membuang semua non-digit: "10000.5" menjadi
//     100005 dan "-50000" menjadi 50000 — itu bug yang diperbaiki.)
//   - Input angka JSON (bukan string) diterima hanya bila integer
//     aman (Number.isSafeInteger): 25000 sah; 10000.5, -50000,
//     NaN/Infinity ditolak. Boolean/null/array/object ditolak
//     (Number(true) === 1 tidak boleh lolos sebagai nominal).
//   - min/max opsional: di luar rentang -> BELOW_MIN / ABOVE_MAX,
//     terpisah dari kesalahan FORMAT supaya pesan ke driver jelas
//     (format salah vs jumlah kurang/lebih).
//
// Hasil: { ok: true, amount } atau
//        { ok: false, code, min?, max? } dengan code salah satu
//        EMPTY | INVALID_FORMAT | NOT_INTEGER | NEGATIVE |
//        BELOW_MIN | ABOVE_MAX. Pemanggil memetakan code ke pesan
//        i18n (driver.js untuk UI, server-errors.js untuk server).

const PLAIN_DIGITS = /^\d+$/;
const GROUPED_ID = /^\d{1,3}(\.\d{3})+$/;

export function parseRupiahAmount(input, { min = null, max = null } = {}) {
  let amount;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return { ok: false, code: "INVALID_FORMAT" };
    if (input < 0) return { ok: false, code: "NEGATIVE" };
    if (!Number.isSafeInteger(input)) return { ok: false, code: "NOT_INTEGER" };
    amount = input;
  } else if (typeof input === "string") {
    const s = input.trim();
    if (s === "") return { ok: false, code: "EMPTY" };
    if (s.startsWith("-") || s.startsWith("+")) {
      // "-50000" jelas negatif; "+50000" tanda eksplisit tidak
      // diterima supaya tidak ada bentuk ambigu yang lolos.
      return { ok: false, code: s.startsWith("-") ? "NEGATIVE" : "INVALID_FORMAT" };
    }
    if (!PLAIN_DIGITS.test(s) && !GROUPED_ID.test(s)) {
      return { ok: false, code: "INVALID_FORMAT" };
    }
    const digits = s.replaceAll(".", "");
    // Nol di depan ("025000", "0.000") ditolak: bentuk tidak baku
    // yang rawan salah baca; "0" sendiri sah sebagai angka (lalu
    // kena BELOW_MIN oleh pemanggil bila ada min).
    if (digits.length > 1 && digits.startsWith("0")) {
      return { ok: false, code: "INVALID_FORMAT" };
    }
    amount = Number(digits);
    if (!Number.isSafeInteger(amount)) return { ok: false, code: "INVALID_FORMAT" };
  } else {
    return { ok: false, code: "INVALID_FORMAT" };
  }
  if (min != null && amount < min) return { ok: false, code: "BELOW_MIN", min, max };
  if (max != null && amount > max) return { ok: false, code: "ABOVE_MAX", min, max };
  return { ok: true, amount };
}

// True bila kegagalan parsing adalah soal BENTUK tulisan (bukan
// rentang jumlah) — pemanggil menampilkan pesan format yang jelas.
export function isAmountFormatError(parsed) {
  return (
    parsed != null &&
    parsed.ok === false &&
    ["EMPTY", "INVALID_FORMAT", "NOT_INTEGER", "NEGATIVE"].includes(parsed.code)
  );
}
