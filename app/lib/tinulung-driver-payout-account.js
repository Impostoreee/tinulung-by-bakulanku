// Rekening penarikan driver + kelayakan status driver untuk uang
// (paket bug sedang T Driver poin 3–4, 12 Des 2026). Modul MURNI
// (tanpa DB/React) bersama UI (PayoutSection + TopUpPanel) dan
// server (POST /drivers/me/payouts, POST /drivers/me/deposit-topup,
// POST /drivers/me/payouts/[id]/cancel) supaya aturan yang dilihat
// driver persis sama dengan yang ditegakkan server.
// Uji: scripts/test-driver-payout-account.mjs.
//
// Aturan rekening:
//   - Bank HANYA dari daftar tetap bank Indonesia umum di bawah
//     (bukan teks bebas — teks bebas rawan salah ketik dan admin
//     transfer manual jadi menebak). Klien mengirim kode bank
//     (mis. "BCA"); nama/alias lama yang persis dikenal ("bca",
//     "Bank Central Asia") tetap diterima dan dinormalkan ke label
//     kanonis daftar ini. Di luar daftar -> BANK_NOT_SUPPORTED.
//   - Nomor rekening: hanya digit. Spasi/tanda hubung dari tempelan
//     dibuang lalu hasilnya WAJIB digit semua dan panjangnya wajar
//     untuk bank itu (rentang per bank di daftar). Huruf/simbol
//     lain ditolak apa adanya, tidak diubah diam-diam.
//   - Nama pemilik wajib terisi (min. 3 huruf, maks 100 karakter,
//     tanpa digit). Nama TIDAK wajib sama dengan KTP — keputusan
//     itu menunggu Andrea, jadi di sini hanya format yang dicek.
//
// Aturan status driver (tinulung_drivers.status):
//   - Top up dompet HANYA driver APPROVED. PENDING/REJECTED/
//     SUSPENDED tidak bisa top up supaya tidak mengitari syarat
//     persetujuan (uang masuk ke dompet yang belum/tidak lagi
//     berhak mengambil order).
//   - Penarikan: APPROVED normal. SUSPENDED/REJECTED tetap bisa
//     mengajukan penarikan saldo sisa — pencairan tetap hanya
//     sesudah admin menyetujui (transfer manual + tandai PAID,
//     alur existing), jadi tidak ada uang keluar tanpa persetujuan
//     admin. Pilihan aman sementara; keputusan akhir menunggu
//     Andrea. PENDING belum bisa mengajukan (belum pernah
//     disetujui; sesudah APPROVED/REJECTED jalurnya terbuka).
//
// Pembatalan penarikan oleh driver sendiri: hanya permintaan
// REQUESTED milik sendiri; yang sudah CANCELLED adalah replay
// idempoten (sukses, tanpa perubahan); PAID/REJECTED tidak bisa
// dibatalkan. Reserve adalah turunan baris REQUESTED (migrasi
// 047), jadi begitu status jadi CANCELLED reserve lepas seketika
// dan saldo efektif kembali — tanpa entri ledger apa pun.

// Daftar tetap bank Indonesia umum. accountLengths = rentang
// panjang nomor rekening yang wajar untuk bank itu (digit).
// Rentang sengaja sedikit longgar di bank yang nomornya bervariasi
// antar produk supaya rekening sah tidak ditolak, tetapi tetap
// menolak nomor yang jelas salah (terlalu pendek/panjang).
export const DRIVER_PAYOUT_BANKS = [
  { code: "BCA", label: "BCA", minLength: 10, maxLength: 10, aliases: ["bank central asia"] },
  { code: "BRI", label: "BRI", minLength: 15, maxLength: 15, aliases: ["bank rakyat indonesia"] },
  { code: "MANDIRI", label: "Mandiri", minLength: 13, maxLength: 13, aliases: ["bank mandiri"] },
  { code: "BNI", label: "BNI", minLength: 10, maxLength: 10, aliases: ["bank negara indonesia"] },
  { code: "BSI", label: "BSI", minLength: 10, maxLength: 10, aliases: ["bank syariah indonesia"] },
  { code: "BTN", label: "BTN", minLength: 16, maxLength: 16, aliases: ["bank tabungan negara"] },
  { code: "CIMB", label: "CIMB Niaga", minLength: 13, maxLength: 14, aliases: ["cimb niaga"] },
  { code: "DANAMON", label: "Danamon", minLength: 10, maxLength: 12, aliases: ["bank danamon"] },
  { code: "PERMATA", label: "Permata", minLength: 10, maxLength: 10, aliases: ["bank permata", "permatabank"] },
  { code: "OCBC", label: "OCBC", minLength: 12, maxLength: 12, aliases: ["ocbc nisp", "bank ocbc nisp"] },
  { code: "PANIN", label: "Panin", minLength: 10, maxLength: 10, aliases: ["bank panin"] },
  { code: "MAYBANK", label: "Maybank", minLength: 10, maxLength: 10, aliases: ["maybank indonesia", "bank maybank"] },
  { code: "MUAMALAT", label: "Muamalat", minLength: 10, maxLength: 10, aliases: ["bank muamalat"] },
  { code: "MEGA", label: "Mega", minLength: 12, maxLength: 15, aliases: ["bank mega"] },
  { code: "BTPN", label: "BTPN / Jenius", minLength: 13, maxLength: 13, aliases: ["jenius", "bank btpn"] },
  { code: "JAGO", label: "Bank Jago", minLength: 12, maxLength: 12, aliases: ["jago"] },
  { code: "SEABANK", label: "SeaBank", minLength: 12, maxLength: 12, aliases: ["sea bank", "bank seabank"] },
  { code: "BLU", label: "blu by BCA Digital", minLength: 12, maxLength: 12, aliases: ["blu", "bca digital"] },
  { code: "ALLO", label: "Allo Bank", minLength: 14, maxLength: 14, aliases: ["allo"] },
  { code: "UOB", label: "UOB", minLength: 10, maxLength: 10, aliases: ["uob indonesia", "bank uob"] },
];

function normalizeBankKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// Cari bank dari kode/label/alias (tidak peka huruf besar-kecil).
// Mengembalikan entri daftar tetap atau null.
export function findPayoutBank(value) {
  const key = normalizeBankKey(value);
  if (!key) return null;
  return (
    DRIVER_PAYOUT_BANKS.find(
      (b) =>
        normalizeBankKey(b.code) === key ||
        normalizeBankKey(b.label) === key ||
        b.aliases.includes(key),
    ) ?? null
  );
}

export const ACCOUNT_HOLDER_MIN_LETTERS = 3;
export const ACCOUNT_HOLDER_MAX_LENGTH = 100;

// Validasi rekening penarikan. Input bebas bentuk dari klien
// (bank_code atau bank_name lama, account_number, account_holder).
// Sukses: { ok:true, bank_code, bank_name (label kanonis),
// account_number (digit saja), account_holder (rapi) }.
// Gagal: { ok:false, code, ... } dengan code BANK_REQUIRED |
// BANK_NOT_SUPPORTED | ACCOUNT_NUMBER_REQUIRED |
// ACCOUNT_NUMBER_INVALID | ACCOUNT_HOLDER_REQUIRED |
// ACCOUNT_HOLDER_INVALID. Urutan cek bank -> nomor -> pemilik
// supaya pesan pertama yang dilihat driver adalah yang paling
// mendasar.
export function validatePayoutBankAccount({ bank, accountNumber, accountHolder } = {}) {
  const bankRaw = typeof bank === "string" ? bank.trim() : "";
  if (!bankRaw) return { ok: false, code: "BANK_REQUIRED", field: "bank" };
  const entry = findPayoutBank(bankRaw);
  if (!entry) return { ok: false, code: "BANK_NOT_SUPPORTED", field: "bank" };

  const numberRaw = typeof accountNumber === "string" ? accountNumber.trim() : "";
  if (!numberRaw) {
    return { ok: false, code: "ACCOUNT_NUMBER_REQUIRED", field: "account_number" };
  }
  // Spasi/tanda hubung tempelan dibuang; sisanya wajib digit semua.
  const digits = numberRaw.replace(/[\s-]/g, "");
  if (
    !/^\d+$/.test(digits) ||
    digits.length < entry.minLength ||
    digits.length > entry.maxLength
  ) {
    return {
      ok: false,
      code: "ACCOUNT_NUMBER_INVALID",
      field: "account_number",
      bank_code: entry.code,
      min_length: entry.minLength,
      max_length: entry.maxLength,
    };
  }

  const holderRaw = typeof accountHolder === "string" ? accountHolder : "";
  const holder = holderRaw.trim().replace(/\s+/g, " ");
  if (!holder) {
    return { ok: false, code: "ACCOUNT_HOLDER_REQUIRED", field: "account_holder" };
  }
  const letters = holder.match(/\p{L}/gu)?.length ?? 0;
  if (
    letters < ACCOUNT_HOLDER_MIN_LETTERS ||
    holder.length > ACCOUNT_HOLDER_MAX_LENGTH ||
    /\d/.test(holder)
  ) {
    return { ok: false, code: "ACCOUNT_HOLDER_INVALID", field: "account_holder" };
  }

  return {
    ok: true,
    bank_code: entry.code,
    bank_name: entry.label,
    account_number: digits,
    account_holder: holder,
  };
}

// Kelayakan status driver. Status tak dikenal/kosong diperlakukan
// paling aman: tidak bisa top up, tidak bisa mengajukan penarikan.
export function driverCanTopup(status) {
  return status === "APPROVED";
}

export function driverCanRequestPayout(status) {
  return status === "APPROVED" || status === "SUSPENDED" || status === "REJECTED";
}

// Keputusan pembatalan penarikan oleh driver sendiri (murni;
// route menegakkannya atomik di DB). payout null / bukan milik
// driver ini -> NOT_FOUND (anti-IDOR: keberadaan baris orang lain
// tidak dibocorkan). REQUESTED -> CANCEL. CANCELLED -> replay
// idempoten. PAID/REJECTED -> NOT_CANCELLABLE.
export function payoutCancelDecision({ payout, driverId } = {}) {
  if (!payout || payout.driver_id !== driverId) {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (payout.status === "REQUESTED") return { ok: true, code: "CANCEL" };
  if (payout.status === "CANCELLED") {
    return { ok: true, code: "ALREADY_CANCELLED", replayed: true };
  }
  return { ok: false, code: "NOT_CANCELLABLE", status: payout.status ?? null };
}
