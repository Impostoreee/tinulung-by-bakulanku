// Uji logika murni UI merchant (bug prioritas audit 12 Des 2026):
// jendela respons order terjadwal, badge actionable, token urutan
// muat, guard sinkron klik ganda. Jalankan: node scripts/test-merchant-ui-logic.mjs
import assert from "node:assert/strict";
import {
  orderRespondState,
  actionablePendingCount,
  createLoadSeq,
  createSyncGuard,
  jakartaTomorrow8am,
  merchantSwitchAction,
  RESPOND_WINDOW_MS,
  isValidIndonesianMobile,
  isValidShopPhone,
  isValidAccountNumber,
  isValidBankName,
  normalizeIdentityName,
  accountHolderMatchesKtp,
  validateMenuClient,
  MERCHANT_BANKS,
} from "../app/lib/tinulung-merchant-ui-logic.js";

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`OK   ${name}`);
}

const now = Date.parse("2026-12-12T10:00:00+07:00");
const iso = (ms) => new Date(ms).toISOString();

ok("order biasa tanpa jadwal bisa direspons", () => {
  assert.equal(orderRespondState({}, now).canRespond, true);
});

ok("order terjadwal besok belum bisa direspons", () => {
  const o = {
    can_respond: false,
    scheduled_at: iso(now + 24 * 3600e3),
    respond_opens_at: iso(now + 24 * 3600e3 - RESPOND_WINDOW_MS),
  };
  const s = orderRespondState(o, now);
  assert.equal(s.canRespond, false);
  assert.equal(s.scheduled, true);
  assert.equal(s.opensAtMs, now + 24 * 3600e3 - RESPOND_WINDOW_MS);
});

ok("jendela terbuka sesudah potret server: tombol aktif tanpa polling", () => {
  const o = {
    can_respond: false,
    scheduled_at: iso(now + 10 * 60e3),
    respond_opens_at: iso(now - 20 * 60e3),
  };
  assert.equal(orderRespondState(o, now).canRespond, true);
});

ok("order lama tanpa can_respond diturunkan dari scheduled_at", () => {
  const far = { scheduled_at: iso(now + 2 * 3600e3) };
  assert.equal(orderRespondState(far, now).canRespond, false);
  const near = { scheduled_at: iso(now + 10 * 60e3) };
  assert.equal(orderRespondState(near, now).canRespond, true);
});

ok("badge hanya menghitung yang bisa direspons", () => {
  const pending = [
    {},
    { can_respond: false, scheduled_at: iso(now + 24 * 3600e3), respond_opens_at: iso(now + 23.5 * 3600e3) },
    { can_respond: true, scheduled_at: iso(now + 10 * 60e3), respond_opens_at: iso(now - 20 * 60e3) },
  ];
  assert.equal(actionablePendingCount(pending, now), 2);
  assert.equal(actionablePendingCount(null, now), 0);
});

ok("token urutan: load lama yang selesai belakangan dibuang", () => {
  const seq = createLoadSeq();
  const first = seq.next();
  const second = seq.next();
  assert.equal(seq.isCurrent(first), false);
  assert.equal(seq.isCurrent(second), true);
  seq.invalidate();
  assert.equal(seq.isCurrent(second), false);
});

ok("guard sinkron: ketukan kedua pada tick sama ditolak", () => {
  const g = createSyncGuard();
  assert.equal(g.tryLock(), true);
  assert.equal(g.tryLock(), false);
  g.unlock();
  assert.equal(g.tryLock(), true);
});

ok("besok 08.00 Asia/Jakarta, bukan zona perangkat", () => {
  // 12 Des 20.00 WIB -> 13 Des 08.00 WIB = 13 Des 01.00 UTC.
  assert.equal(
    jakartaTomorrow8am(new Date("2026-12-12T13:00:00.000Z")).toISOString(),
    "2026-12-13T01:00:00.000Z",
  );
  // 12 Des 01.00 WIB (perangkat zona AS masih 11 Des) -> tetap
  // besok menurut Jakarta: 13 Des 08.00 WIB.
  assert.equal(
    jakartaTomorrow8am(new Date("2026-12-11T18:00:00.000Z")).toISOString(),
    "2026-12-13T01:00:00.000Z",
  );
  // Lewat tengah malam Jakarta: 13 Des 00.30 WIB -> 14 Des 08.00 WIB.
  assert.equal(
    jakartaTomorrow8am(new Date("2026-12-12T17:30:00.000Z")).toISOString(),
    "2026-12-14T01:00:00.000Z",
  );
  // Batas tahun: 31 Des 23.00 WIB -> 1 Jan 08.00 WIB.
  assert.equal(
    jakartaTomorrow8am(new Date("2026-12-31T16:00:00.000Z")).toISOString(),
    "2027-01-01T01:00:00.000Z",
  );
});

ok("aksi saklar mengikuti status efektif, bukan is_open mentah", () => {
  assert.equal(merchantSwitchAction({ isOpenNow: true, alasan: "BUKA", isOpen: true, canManageShop: false }), "close");
  assert.equal(merchantSwitchAction({ isOpenNow: false, alasan: "SAKLAR_TUTUP", isOpen: false, canManageShop: false }), "open");
  assert.equal(merchantSwitchAction({ isOpenNow: false, alasan: "TUTUP_SEMENTARA", isOpen: true, canManageShop: true }), "cancel-temp");
  assert.equal(merchantSwitchAction({ isOpenNow: false, alasan: "TUTUP_SEMENTARA", isOpen: true, canManageShop: false }), "temp-locked");
  assert.equal(merchantSwitchAction({ isOpenNow: false, alasan: "DI_LUAR_JAM", isOpen: true, canManageShop: true }), "explain");
  assert.equal(merchantSwitchAction({ isOpenNow: false, alasan: "LIBUR", isOpen: true, canManageShop: true }), "explain");
  assert.equal(merchantSwitchAction({ isOpenNow: false, alasan: "BELUM_DISETUJUI", isOpen: false, canManageShop: true }), "prepare");
});

// ---------- validasi klien form merchant (bug sisa C) ----------

ok("HP Indonesia: 08 total 10-15 digit, +62/62 setara", () => {
  assert.equal(isValidIndonesianMobile("0812345678"), true); // 10
  assert.equal(isValidIndonesianMobile("081234567890123"), true); // 15
  assert.equal(isValidIndonesianMobile("+62 812-3456-7890"), true);
  assert.equal(isValidIndonesianMobile("628123456789"), true);
  assert.equal(isValidIndonesianMobile("081234567"), false); // 9
  assert.equal(isValidIndonesianMobile("0812345678901234"), false); // 16
  assert.equal(isValidIndonesianMobile("07123456789"), false); // bukan 08
  assert.equal(isValidIndonesianMobile("0812abc6789"), false);
  assert.equal(isValidIndonesianMobile(""), false);
});

ok("telepon warung: HP atau rumah berkode area", () => {
  assert.equal(isValidShopPhone("081234567890"), true);
  assert.equal(isValidShopPhone("0271-123456"), true);
  assert.equal(isValidShopPhone("0215551234"), true);
  assert.equal(isValidShopPhone("08123"), false); // HP kependekan, bukan kode area
  assert.equal(isValidShopPhone("12345"), false);
});

ok("rekening: digit saja 8-20, spasi/strip pemisah boleh", () => {
  assert.equal(isValidAccountNumber("12345678"), true);
  assert.equal(isValidAccountNumber("1234 5678 9012"), true);
  assert.equal(isValidAccountNumber("123-456-789"), true);
  assert.equal(isValidAccountNumber("1234567"), false);
  assert.equal(isValidAccountNumber("1".repeat(21)), false);
  assert.equal(isValidAccountNumber("1234567a"), false);
  assert.equal(isValidAccountNumber(""), false);
});

ok("bank: daftar umum + nama bebas tervalidasi", () => {
  assert.ok(MERCHANT_BANKS.includes("BCA"));
  assert.ok(MERCHANT_BANKS.includes("Bank Mandiri"));
  for (const b of MERCHANT_BANKS) assert.equal(isValidBankName(b), true, b);
  assert.equal(isValidBankName("Bank Nusantara"), true);
  assert.equal(isValidBankName("Lainnya"), false);
  assert.equal(isValidBankName("B"), false);
  assert.equal(isValidBankName("Bank!@#"), false);
  assert.equal(isValidBankName(""), false);
});

ok("nama rekening vs KTP: normalisasi sama server", () => {
  assert.equal(normalizeIdentityName("  Budi   Santoso "), "BUDI SANTOSO");
  assert.equal(accountHolderMatchesKtp("Budi Santoso", "BUDI  SANTOSO"), true);
  assert.equal(accountHolderMatchesKtp("Budi Santoso, S.E.", "budi santoso s e"), true);
  assert.equal(accountHolderMatchesKtp("André Wijaya", "ANDRE WIJAYA"), true);
  assert.equal(accountHolderMatchesKtp("Budi Santoso", "Budi Santosa"), false);
  assert.equal(accountHolderMatchesKtp("", "Budi Santoso"), false);
  assert.equal(accountHolderMatchesKtp("Budi Santoso", ""), false);
});

ok("menu: batas server validateMenuInput", () => {
  assert.deepEqual(
    validateMenuClient({ nama: "Nasi", harga: "15000", kategori: "Makanan", deskripsi: "", urutan: "0" }),
    {},
  );
  assert.deepEqual(validateMenuClient({ nama: "Gratis", harga: "0", urutan: "" }), {});
  assert.equal(validateMenuClient({ nama: "", harga: "1000" }).nama, "required");
  assert.equal(validateMenuClient({ nama: "x".repeat(121), harga: "1000" }).nama, "too_long");
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "" }).harga, "required");
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "100000000" }).harga, undefined);
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "100000001" }).harga, "invalid");
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "-5000" }).harga, "invalid");
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "15.000" }).harga, "invalid");
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "1000", urutan: "9999" }).urutan, undefined);
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "1000", urutan: "10000" }).urutan, "invalid");
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "1000", urutan: "-1" }).urutan, "invalid");
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "1000", kategori: "k".repeat(61) }).kategori, "too_long");
  assert.equal(validateMenuClient({ nama: "Nasi", harga: "1000", deskripsi: "d".repeat(1001) }).deskripsi, "too_long");
});

console.log(`\nSEMUA LULUS (${passed} cek)`);
