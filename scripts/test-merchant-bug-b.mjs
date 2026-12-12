// Uji lokal perbaikan bug T-Merchant jalur B (bug 4,5,6,7,9,13) —
// tanpa DB. Jalankan: node scripts/test-merchant-bug-b.mjs
delete process.env.DATABASE_URL;

const {
  isMerchantLocked,
  merchantLockedError,
  staffInviteLimitReached,
  serializeStaffInvitation,
  STAFF_INVITE_MAX_PENDING,
  STAFF_INVITE_MAX_PER_DAY,
} = await import("../app/lib/tinulung-merchant-access.js");
const {
  isValidMerchantReviewTransition,
  merchantDeleteBlockers,
  bankDetailsChanged,
  accountHolderMatchesKtp,
  serializeMerchant,
} = await import("../app/lib/tinulung-merchant.js");
const { serializeMerchantOrder } = await import(
  "../app/lib/tinulung-merchant-orders.js"
);
const { merchantDict } = await import("../app/lib/i18n/merchant.js");
const { serverErrorDict } = await import("../app/lib/i18n/server-errors.js");

let total = 0;
let gagal = 0;
function cek(nama, aktual, harap) {
  total += 1;
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(
    `${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`,
  );
  if (!ok) gagal += 1;
}

// ---------- bug 4: REJECTED dikunci seperti SUSPENDED ----------
cek("SUSPENDED terkunci", isMerchantLocked("SUSPENDED"), true);
cek("REJECTED terkunci", isMerchantLocked("REJECTED"), true);
cek("rejected huruf kecil terkunci", isMerchantLocked("rejected"), true);
cek("PENDING tidak terkunci (persiapan boleh)", isMerchantLocked("PENDING"), false);
cek("APPROVED tidak terkunci", isMerchantLocked("APPROVED"), false);
cek("status kosong tidak terkunci", isMerchantLocked(null), false);
const lockedRejected = merchantLockedError("id", "REJECTED");
cek("error REJECTED 403", lockedRejected.status, 403);
cek(
  "error REJECTED kode+pesan",
  await lockedRejected.clone().json().then((b) => [b.code, b.error.includes("ditolak")]),
  ["REJECTED", true],
);
const lockedSuspended = merchantLockedError("en", "SUSPENDED");
cek(
  "error SUSPENDED kode tetap SUSPENDED",
  await lockedSuspended.clone().json().then((b) => b.code),
  "SUSPENDED",
);
cek("APPROVED tanpa error kunci", merchantLockedError("id", "APPROVED"), null);

// ---------- bug 5: undangan pending, batas, anti-enumerasi ----------
cek("batas pending belum tercapai",
  staffInviteLimitReached({ pendingCount: STAFF_INVITE_MAX_PENDING - 1, createdLastDay: 0 }), false);
cek("batas pending tercapai",
  staffInviteLimitReached({ pendingCount: STAFF_INVITE_MAX_PENDING, createdLastDay: 0 }), true);
cek("batas harian tercapai",
  staffInviteLimitReached({ pendingCount: 0, createdLastDay: STAFF_INVITE_MAX_PER_DAY }), true);
const inviteSer = serializeStaffInvitation({
  id: "inv-1", merchant_id: "m-1", phone: "+6281234567890", role: "STAFF",
  status: "PENDING", expires_at: "2026-12-19T00:00:00Z",
  created_at: "2026-12-12T00:00:00Z",
  // Kolom yang tidak boleh bocor ke pengundang:
  user_name: "Nama Rahasia", user_email: "rahasia@contoh.id", name: "X", email: "y@z.id",
});
cek("serial undangan tanpa nama/email pemilik nomor",
  Object.keys(inviteSer).sort(),
  ["created_at", "expires_at", "id", "merchant_id", "phone", "role", "status"]);

// ---------- bug 6: hapus merchant ----------
cek("hapus boleh bila bersih",
  merchantDeleteBlockers({ balance: 0, pendingPayouts: 0, activeOrders: 0, payoutsWithAmount: 0 }), []);
cek("saldo bukan nol menghalangi",
  merchantDeleteBlockers({ balance: 5000 }), ["BALANCE_NOT_ZERO"]);
cek("saldo negatif menghalangi",
  merchantDeleteBlockers({ balance: -1000 }), ["BALANCE_NOT_ZERO"]);
cek("payout pending menghalangi",
  merchantDeleteBlockers({ pendingPayouts: 1, payoutsWithAmount: 1 }),
  ["PENDING_PAYOUT", "PAYOUT_HISTORY"]);
cek("order aktif menghalangi",
  merchantDeleteBlockers({ activeOrders: 2 }), ["ACTIVE_ORDER"]);
cek("riwayat payout beruang menghalangi walau saldo nol",
  merchantDeleteBlockers({ balance: 0, payoutsWithAmount: 3 }), ["PAYOUT_HISTORY"]);

// ---------- bug 7: ganti rekening ----------
const currentBank = {
  bank_name: "BCA", account_number: "1234567890", account_holder: "Budi Santoso",
};
cek("PATCH profil tanpa field rekening = tidak berubah",
  bankDetailsChanged(currentBank, { nama: "Warung Baru" }), false);
cek("kirim ulang nilai sama = tidak berubah",
  bankDetailsChanged(currentBank, { ...currentBank }), false);
cek("nama sama beda kapital/spasi = tidak berubah",
  bankDetailsChanged(currentBank, { account_holder: "BUDI  santoso" }), false);
cek("nomor sama beda format = tidak berubah",
  bankDetailsChanged(currentBank, { account_number: "1234-5678-90" }), false);
cek("ganti nomor saja = berubah (cek KTP+step-up)",
  bankDetailsChanged(currentBank, { account_number: "999888777" }), true);
cek("ganti bank = berubah",
  bankDetailsChanged(currentBank, { bank_name: "BRI" }), true);
cek("ganti nama pemilik = berubah",
  bankDetailsChanged(currentBank, { account_holder: "Orang Lain" }), true);
cek("KTP cocok ternormalisasi",
  accountHolderMatchesKtp("Budi Santoso", "BUDI  SANTOSO"), true);
cek("KTP kosong tidak cocok (tidak dilewati diam-diam)",
  accountHolderMatchesKtp("", "Budi Santoso"), false);
cek("pemilik rekening kosong tidak cocok",
  accountHolderMatchesKtp("Budi Santoso", ""), false);
cek("KTP null tidak cocok", accountHolderMatchesKtp(null, null), false);

// ---------- bug 9: serializer order per peran ----------
const order = {
  id: "o-1", merchant_id: "m-1", status: "SEARCHING",
  merchant_status: "PENDING", payment_method: "Saldo",
  customer_name: "Pelanggan", owner_name: "Budi Santoso",
  merchant_food_total: 50000, merchant_commission_percent: 10,
  merchant_commission_amount: 5000, merchant_net_amount: 45000,
  fare_snapshot: { food_order: { total: 50000, items: [], merchant_nama: "Warung" } },
  created_at: "2026-12-12T00:00:00Z",
};
const serOwner = serializeMerchantOrder(order, { accessRole: "OWNER" });
cek("OWNER melihat komisi+bersih+owner_name",
  [serOwner.merchant_commission_percent, serOwner.merchant_commission_amount,
   serOwner.merchant_net_amount, serOwner.owner_name],
  [10, 5000, 45000, "Budi Santoso"]);
for (const role of ["MANAGER", "STAFF", null, undefined]) {
  const ser = serializeMerchantOrder(order, { accessRole: role });
  cek(`${role ?? "tanpa peran"} bersih dari komisi/bersih/owner_name`,
    [ser.merchant_commission_percent, ser.merchant_commission_amount,
     ser.merchant_net_amount, ser.owner_name, ser.merchant_food_total],
    [null, null, null, null, 50000]);
}

// ---------- bug 13: transisi review + reviewed_by ----------
const sah = [
  ["PENDING", "APPROVED"], ["PENDING", "REJECTED"],
  ["APPROVED", "SUSPENDED"],
  ["REJECTED", "APPROVED"], ["SUSPENDED", "APPROVED"],
];
for (const [from, to] of sah) {
  cek(`transisi ${from}->${to} sah`, isValidMerchantReviewTransition(from, to), true);
}
const tidakSah = [
  ["PENDING", "SUSPENDED"], ["PENDING", "PENDING"],
  ["APPROVED", "APPROVED"], ["APPROVED", "REJECTED"], ["APPROVED", "PENDING"],
  ["REJECTED", "REJECTED"], ["REJECTED", "SUSPENDED"],
  ["SUSPENDED", "SUSPENDED"], ["SUSPENDED", "REJECTED"],
  ["", "APPROVED"], ["PENDING", ""],
];
for (const [from, to] of tidakSah) {
  cek(`transisi ${from || "(kosong)"}->${to || "(kosong)"} ditolak`,
    isValidMerchantReviewTransition(from, to), false);
}
const merchantRow = {
  id: "m-1", nama: "Warung", status: "APPROVED",
  reviewed_by: "admin-1", reviewed_at: "2026-12-12T00:00:00Z",
};
cek("reviewed_by tampil ke admin",
  serializeMerchant(merchantRow, { admin: true }).reviewed_by, "admin-1");
cek("reviewed_by disembunyikan dari pemilik",
  serializeMerchant(merchantRow, { accessRole: "OWNER" }).reviewed_by, null);

// ---------- i18n paritas kunci baru ----------
const kunciBaruMerchant = [
  "mrc.common.lockedNote", "mrc.staff.pendingTitle", "mrc.staff.pendingEmpty",
  "mrc.staff.pendingNote", "mrc.staff.invitePending", "mrc.staff.revokeInvite",
  "mrc.staff.inviteRevoked", "mrc.login.acceptInvite",
  "mrc.login.acceptInviteHint", "mrc.login.yourName", "mrc.login.yourNamePh",
  "mrc.profile.bankPassword", "mrc.profile.bankPasswordHint",
  "mrc.profile.bankPasswordRequired",
];
for (const key of kunciBaruMerchant) {
  cek(`i18n merchant ${key} id+en`,
    [typeof merchantDict.id[key], typeof merchantDict.en[key]], ["string", "string"]);
}
const kunciBaruServer = [
  "srv.merchant.rejected_locked", "srv.merchant.bank_step_up_required",
  "srv.merchant.bank_step_up_failed", "srv.merchant.bank_snapshot_notice",
  "srv.merchant.delete_blocked", "srv.merchant.admin_review_transition_invalid",
  "srv.merchant.staff_invite_pending", "srv.merchant.staff_invite_limit",
  "srv.merchant.staff_invite_name_required", "srv.merchant.staff_invite_accepted",
];
for (const key of kunciBaruServer) {
  cek(`i18n server ${key} id+en`,
    [typeof serverErrorDict.id[key], typeof serverErrorDict.en[key]],
    ["string", "string"]);
}
// Paritas penuh kedua kamus (tidak ada kunci yatim satu bahasa).
cek("paritas penuh kamus merchant",
  JSON.stringify(Object.keys(merchantDict.id).sort()) ===
    JSON.stringify(Object.keys(merchantDict.en).sort()), true);
cek("paritas penuh kamus server-errors",
  JSON.stringify(Object.keys(serverErrorDict.id).sort()) ===
    JSON.stringify(Object.keys(serverErrorDict.en).sort()), true);

console.log(`\n${total - gagal}/${total} cek lolos${gagal ? `, ${gagal} GAGAL` : ""}.`);
if (gagal) process.exit(1);
console.log("SEMUA UJI LULUS");
