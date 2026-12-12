// Uji lokal parsing nominal ketat + kunci idempotensi top up driver
// (paket bug sedang T Driver, 12 Des 2026) — tanpa DB.
// Jalankan: node scripts/test-driver-money-amount.mjs
//
// Yang dibuktikan:
//   1. parseRupiahAmount (modul bersama UI + server): digit polos dan
//      pemisah ribuan titik ala Indonesia yang tidak ambigu diterima;
//      "10000.5", "-50000", "1e5", huruf/simbol DITOLAK apa adanya
//      (tidak diam-diam berubah angka seperti perilaku lama).
//   2. createTopupAttempt: kunci stabil per percobaan yang sama
//      (retry gagal jaringan memakai kunci sama), kunci baru hanya
//      sesudah sukses (clear) atau nominal berubah; kunci sinkron
//      anti klik-ganda.
//   3. Validasi server (validateDriverTopup / validatePayoutRequest)
//      memakai parsing yang sama persis.
//   4. Pesan i18n baru ada di id DAN en (driver + server-errors).
delete process.env.DATABASE_URL;

const { parseRupiahAmount, isAmountFormatError } = await import(
  "../app/lib/tinulung-rupiah-amount.js"
);
const { createTopupAttempt } = await import("../app/lib/tinulung-topup-attempt.js");
const bal = await import("../app/lib/tinulung-driver-balance.js");
const { driverDict } = await import("../app/lib/i18n/driver.js");
const { serverErrorDict } = await import("../app/lib/i18n/server-errors.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---------- 1. parsing: yang diterima ----------
for (const [input, harap] of [
  ["25000", 25000],
  ["10000", 10000],
  ["1000000", 1000000],
  ["25.000", 25000], // pemisah ribuan Indonesia, tidak ambigu
  ["10.000", 10000],
  ["1.000.000", 1000000],
  ["10.000.000", 10000000],
  [" 25000 ", 25000], // spasi ujung ditoleransi
  [25000, 25000], // angka JSON integer
  ["0", 0],
]) {
  cek(`terima ${JSON.stringify(input)}`, parseRupiahAmount(input), { ok: true, amount: harap });
}

// ---------- 2. parsing: yang ditolak, tidak berubah angka ----------
for (const [input, code] of [
  ["10000.5", "INVALID_FORMAT"], // desimal titik — dulu jadi 100005 di UI
  ["10000,50", "INVALID_FORMAT"], // desimal koma
  ["25.00", "INVALID_FORMAT"], // kelompok sesudah titik bukan 3 digit
  ["25.0000", "INVALID_FORMAT"],
  ["1.00.000", "INVALID_FORMAT"],
  [".5000", "INVALID_FORMAT"],
  ["5000.", "INVALID_FORMAT"],
  ["-50000", "NEGATIVE"], // dulu jadi 50000 di UI
  ["+50000", "INVALID_FORMAT"],
  ["1e5", "INVALID_FORMAT"], // dulu Number() server menerima 100000
  ["25rb", "INVALID_FORMAT"],
  ["Rp25.000", "INVALID_FORMAT"],
  ["25 000", "INVALID_FORMAT"],
  ["25,000", "INVALID_FORMAT"], // pemisah koma bukan gaya Indonesia
  ["025000", "INVALID_FORMAT"], // nol di depan
  ["", "EMPTY"],
  ["   ", "EMPTY"],
  [10000.5, "NOT_INTEGER"],
  [-50000, "NEGATIVE"],
  [NaN, "INVALID_FORMAT"],
  [Infinity, "INVALID_FORMAT"],
  [true, "INVALID_FORMAT"],
  [null, "INVALID_FORMAT"],
  [undefined, "INVALID_FORMAT"],
  [[25000], "INVALID_FORMAT"],
  [{ amount: 25000 }, "INVALID_FORMAT"],
  ["99999999999999999999", "INVALID_FORMAT"], // di luar integer aman
]) {
  const r = parseRupiahAmount(input);
  cek(`tolak ${JSON.stringify(input) ?? String(input)}`, [r.ok, r.code, isAmountFormatError(r)], [false, code, true]);
}

// ---------- 3. rentang min/max terpisah dari format ----------
cek("di bawah min", parseRupiahAmount("5000", { min: 10000, max: 10000000 }),
  { ok: false, code: "BELOW_MIN", min: 10000, max: 10000000 });
cek("di atas maks", parseRupiahAmount("20.000.000", { min: 10000, max: 10000000 }),
  { ok: false, code: "ABOVE_MAX", min: 10000, max: 10000000 });
cek("rentang bukan kesalahan format",
  isAmountFormatError(parseRupiahAmount("5000", { min: 10000 })), false);

// ---------- 4. kunci idempotensi stabil per percobaan ----------
{
  let n = 0;
  const attempt = createTopupAttempt({ generateKey: () => `kunci-${++n}` });
  const k1 = attempt.keyFor(25000);
  cek("kunci pertama dibuat", k1, "kunci-1");
  // Retry sesudah gagal jaringan: nominal sama -> kunci SAMA.
  cek("retry nominal sama kunci sama", attempt.keyFor(25000), "kunci-1");
  cek("retry ketiga tetap sama", attempt.keyFor(25000), "kunci-1");
  cek("tidak ada kunci baru terbuang", n, 1);
  // Nominal berubah -> kunci baru (kunci lama terikat nominal lama).
  cek("nominal berubah kunci baru", attempt.keyFor(50000), "kunci-2");
  cek("retry nominal baru stabil", attempt.keyFor(50000), "kunci-2");
  // Kembali ke nominal semula: kunci semula dipakai lagi, karena
  // percobaan 25000 itu mungkin sudah tercatat di server walau
  // responsnya hilang — kunci baru di sini bisa mendebit dua kali.
  cek("kembali ke nominal semula kunci semula", attempt.keyFor(25000), "kunci-1");
  // Sukses nominal 25000 -> clear(25000) -> top up berikutnya
  // nominal sama adalah percobaan baru = kunci baru; kunci nominal
  // 50000 yang belum terkonfirmasi tetap dipegang.
  attempt.clear(25000);
  cek("sesudah sukses kunci baru walau nominal sama", attempt.keyFor(25000), "kunci-3");
  cek("kunci nominal lain tetap dipegang", attempt.keyFor(50000), "kunci-2");
  cek("peek percobaan berjalan", attempt.peek(), { amount: 50000, key: "kunci-2" });
  // Kunci sinkron anti klik-ganda.
  cek("begin pertama lolos", attempt.begin(), true);
  cek("begin kedua saat proses ditolak", attempt.begin(), false);
  cek("isInFlight saat proses", attempt.isInFlight(), true);
  attempt.end();
  cek("begin sesudah selesai lolos lagi", attempt.begin(), true);
  attempt.end();
}

// ---------- 5. validasi server memakai parsing yang sama ----------
cek("server topup terima '25.000'",
  bal.validateDriverTopup({ amount: "25.000", idempotencyKey: "kunci-12345" }),
  { ok: true, amount: 25000, key: "kunci-12345" });
for (const bad of ["10000.5", "-50000", "1e5", "25rb", 10000.5, -50000, true]) {
  const r = bal.validateDriverTopup({ amount: bad, idempotencyKey: "kunci-12345" });
  cek(`server topup tolak ${JSON.stringify(bad)}`, [r.ok, r.code], [false, "INVALID_AMOUNT"]);
}
cek("server topup alasan format diteruskan",
  bal.validateDriverTopup({ amount: "1e5", idempotencyKey: "kunci-12345" }).reason,
  "INVALID_FORMAT");
cek("server topup alasan rentang diteruskan",
  bal.validateDriverTopup({ amount: 5000, idempotencyKey: "kunci-12345" }).reason,
  "BELOW_MIN");
cek("server tarik terima '25.000'",
  bal.validatePayoutRequest({ amount: "25.000", wallet: 30000 }).ok, true);
for (const bad of ["10000.5", "-50000", "1e5", "25rb", 25000.5]) {
  const r = bal.validatePayoutRequest({ amount: bad, wallet: 100000 });
  cek(`server tarik tolak ${JSON.stringify(bad)}`, [r.ok, r.code], [false, "INVALID_AMOUNT"]);
}

// ---------- 6. paritas i18n pesan baru id/en ----------
for (const key of [
  "drv.topup.amountFormat",
  "drv.topup.maxError",
  "drv.topup.retrySame",
  "drv.pay.amountFormat",
]) {
  cek(`i18n driver ${key} id+en`,
    [Boolean(driverDict.id[key]), Boolean(driverDict.en[key])], [true, true]);
}
cek("i18n server srv.driver.amount_format_invalid id+en",
  [
    Boolean(serverErrorDict.id["srv.driver.amount_format_invalid"]),
    Boolean(serverErrorDict.en["srv.driver.amount_format_invalid"]),
  ],
  [true, true]);

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
