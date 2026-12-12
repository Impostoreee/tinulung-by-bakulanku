// Uji lokal rekening penarikan driver + kelayakan status +
// pembatalan penarikan (paket bug sedang T Driver poin 3–4,
// 12 Des 2026) — tanpa DB.
// Jalankan: node scripts/test-driver-payout-account.mjs
//
// Yang dibuktikan:
//   1. Bank hanya dari daftar tetap; kode/label/alias dikenal
//      dinormalkan ke label kanonis, di luar daftar ditolak.
//   2. Nomor rekening hanya digit (spasi/tanda hubung tempelan
//      dibuang), panjang wajar per bank; huruf/simbol dan panjang
//      salah ditolak apa adanya.
//   3. Nama pemilik wajib terisi dan berformat wajar (tanpa digit);
//      kesamaan dengan KTP TIDAK ditegakkan (menunggu Andrea).
//   4. Top up hanya APPROVED; penarikan APPROVED/SUSPENDED/
//      REJECTED, bukan PENDING/status tak dikenal.
//   5. Keputusan batal: REQUESTED milik sendiri bisa, CANCELLED
//      replay idempoten, PAID/REJECTED tidak bisa, milik orang
//      lain/tidak ada = NOT_FOUND (anti-IDOR).
//   6. Kunci i18n baru ada di id DAN en (driver + server-errors).
delete process.env.DATABASE_URL;

const {
  DRIVER_PAYOUT_BANKS,
  findPayoutBank,
  validatePayoutBankAccount,
  driverCanTopup,
  driverCanRequestPayout,
  payoutCancelDecision,
} = await import("../app/lib/tinulung-driver-payout-account.js");
const { driverDict } = await import("../app/lib/i18n/driver.js");
const { serverErrorDict } = await import("../app/lib/i18n/server-errors.js");

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(`${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`);
  if (!ok) gagal += 1;
}

// ---------- 1. daftar bank tetap ----------
cek("daftar bank tidak kosong", DRIVER_PAYOUT_BANKS.length >= 15, true);
cek(
  "kode bank unik",
  new Set(DRIVER_PAYOUT_BANKS.map((b) => b.code)).size,
  DRIVER_PAYOUT_BANKS.length,
);
cek(
  "rentang panjang wajar semua bank",
  DRIVER_PAYOUT_BANKS.every(
    (b) => b.minLength >= 8 && b.maxLength >= b.minLength && b.maxLength <= 20,
  ),
  true,
);
cek("kode BCA dikenal", findPayoutBank("BCA")?.label, "BCA");
cek("huruf kecil dikenal", findPayoutBank("bca")?.code, "BCA");
cek("alias lama dikenal", findPayoutBank("Bank Central Asia")?.code, "BCA");
cek("label dikenal", findPayoutBank("CIMB Niaga")?.code, "CIMB");
cek("e-wallet bukan bank", findPayoutBank("DANA"), null);
cek("bank karangan ditolak", findPayoutBank("Bank Antah Berantah"), null);
cek("kosong null", findPayoutBank("  "), null);

// ---------- 2. validasi rekening: yang diterima ----------
cek(
  "BCA 10 digit sah",
  validatePayoutBankAccount({
    bank: "BCA",
    accountNumber: "1234567890",
    accountHolder: "Fajar Wedar Ramdhani",
  }),
  {
    ok: true,
    bank_code: "BCA",
    bank_name: "BCA",
    account_number: "1234567890",
    account_holder: "Fajar Wedar Ramdhani",
  },
);
cek(
  "spasi/tanda hubung tempelan dibuang, disimpan digit saja",
  validatePayoutBankAccount({
    bank: "BRI",
    accountNumber: "1234-5678-9012-345",
    accountHolder: "  Siti   Aminah ",
  }),
  {
    ok: true,
    bank_code: "BRI",
    bank_name: "BRI",
    account_number: "123456789012345",
    account_holder: "Siti Aminah",
  },
);
cek(
  "Mandiri 13 digit sah",
  validatePayoutBankAccount({
    bank: "mandiri",
    accountNumber: "1234567890123",
    accountHolder: "Budi Santoso",
  }).ok,
  true,
);
cek(
  "CIMB 14 digit sah (rentang)",
  validatePayoutBankAccount({
    bank: "CIMB",
    accountNumber: "12345678901234",
    accountHolder: "Budi Santoso",
  }).ok,
  true,
);
cek(
  "nama pemilik beda KTP tetap sah format (keputusan menunggu)",
  validatePayoutBankAccount({
    bank: "BNI",
    accountNumber: "1234567890",
    accountHolder: "Nama Lain Sama Sekali",
  }).ok,
  true,
);

// ---------- 3. validasi rekening: yang ditolak ----------
for (const [nama, input, code] of [
  ["bank kosong", { bank: "", accountNumber: "1234567890", accountHolder: "Budi" }, "BANK_REQUIRED"],
  ["bank di luar daftar", { bank: "DANA", accountNumber: "081234567890", accountHolder: "Budi" }, "BANK_NOT_SUPPORTED"],
  ["nomor kosong", { bank: "BCA", accountNumber: " ", accountHolder: "Budi" }, "ACCOUNT_NUMBER_REQUIRED"],
  ["nomor terlalu pendek BCA", { bank: "BCA", accountNumber: "12345", accountHolder: "Budi" }, "ACCOUNT_NUMBER_INVALID"],
  ["nomor terlalu panjang BCA", { bank: "BCA", accountNumber: "12345678901", accountHolder: "Budi" }, "ACCOUNT_NUMBER_INVALID"],
  ["nomor BRI 10 digit (panjang BCA) ditolak", { bank: "BRI", accountNumber: "1234567890", accountHolder: "Budi" }, "ACCOUNT_NUMBER_INVALID"],
  ["nomor huruf", { bank: "BCA", accountNumber: "12345abcde", accountHolder: "Budi" }, "ACCOUNT_NUMBER_INVALID"],
  ["nomor simbol", { bank: "BCA", accountNumber: "1234.567.890", accountHolder: "Budi" }, "ACCOUNT_NUMBER_INVALID"],
  ["nomor bukan string", { bank: "BCA", accountNumber: 1234567890, accountHolder: "Budi" }, "ACCOUNT_NUMBER_REQUIRED"],
  ["pemilik kosong", { bank: "BCA", accountNumber: "1234567890", accountHolder: "  " }, "ACCOUNT_HOLDER_REQUIRED"],
  ["pemilik terlalu pendek", { bank: "BCA", accountNumber: "1234567890", accountHolder: "Bo" }, "ACCOUNT_HOLDER_INVALID"],
  ["pemilik pakai digit", { bank: "BCA", accountNumber: "1234567890", accountHolder: "Budi123" }, "ACCOUNT_HOLDER_INVALID"],
]) {
  cek(nama, validatePayoutBankAccount(input).code, code);
}
cek(
  "penolakan nomor membawa rentang bank",
  validatePayoutBankAccount({
    bank: "BCA",
    accountNumber: "123",
    accountHolder: "Budi",
  }),
  {
    ok: false,
    code: "ACCOUNT_NUMBER_INVALID",
    field: "account_number",
    bank_code: "BCA",
    min_length: 10,
    max_length: 10,
  },
);

// ---------- 4. kelayakan status ----------
cek("top up APPROVED", driverCanTopup("APPROVED"), true);
for (const s of ["PENDING", "REJECTED", "SUSPENDED", "", null, undefined, "approved"]) {
  cek(`top up ${String(s)} ditolak`, driverCanTopup(s), false);
}
for (const s of ["APPROVED", "SUSPENDED", "REJECTED"]) {
  cek(`penarikan ${s} boleh diajukan`, driverCanRequestPayout(s), true);
}
for (const s of ["PENDING", "", null, undefined]) {
  cek(`penarikan ${String(s)} belum boleh`, driverCanRequestPayout(s), false);
}

// ---------- 5. keputusan batal ----------
const milik = { id: "p1", driver_id: "d1", status: "REQUESTED" };
cek(
  "REQUESTED milik sendiri bisa dibatalkan",
  payoutCancelDecision({ payout: milik, driverId: "d1" }),
  { ok: true, code: "CANCEL" },
);
cek(
  "sudah CANCELLED = replay idempoten",
  payoutCancelDecision({ payout: { ...milik, status: "CANCELLED" }, driverId: "d1" }),
  { ok: true, code: "ALREADY_CANCELLED", replayed: true },
);
for (const s of ["PAID", "REJECTED"]) {
  cek(
    `${s} tidak bisa dibatalkan`,
    payoutCancelDecision({ payout: { ...milik, status: s }, driverId: "d1" }),
    { ok: false, code: "NOT_CANCELLABLE", status: s },
  );
}
cek(
  "milik driver lain = NOT_FOUND (anti-IDOR)",
  payoutCancelDecision({ payout: milik, driverId: "d2" }),
  { ok: false, code: "NOT_FOUND" },
);
cek(
  "tidak ada = NOT_FOUND",
  payoutCancelDecision({ payout: null, driverId: "d1" }),
  { ok: false, code: "NOT_FOUND" },
);

// ---------- 6. i18n paritas id/en ----------
for (const key of [
  "drv.pay.statusCancelled",
  "drv.pay.bankChoose",
  "drv.pay.bankInvalid",
  "drv.pay.accountNumberInvalid",
  "drv.pay.accountNumberHint",
  "drv.pay.accountHolderInvalid",
  "drv.pay.processNote",
  "drv.pay.cancel",
  "drv.pay.cancelConfirm",
  "drv.pay.cancelSuccess",
  "drv.pay.cancelFailed",
  "drv.pay.cancelling",
  "drv.pay.pendingNote",
  "drv.pay.inactiveNote",
  "drv.topup.notApproved",
]) {
  cek(`i18n driver id ${key}`, typeof driverDict.id[key], "string");
  cek(`i18n driver en ${key}`, typeof driverDict.en[key], "string");
}
for (const key of [
  "srv.driver.payout_bank_unsupported",
  "srv.driver.payout_account_invalid",
  "srv.driver.payout_holder_invalid",
  "srv.driver.payout_not_eligible",
  "srv.driver.payout_not_found",
  "srv.driver.payout_not_cancellable",
  "srv.driver.topup_not_approved",
]) {
  cek(`i18n server id ${key}`, typeof serverErrorDict.id[key], "string");
  cek(`i18n server en ${key}`, typeof serverErrorDict.en[key], "string");
}

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
