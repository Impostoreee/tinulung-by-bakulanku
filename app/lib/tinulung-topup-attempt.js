// Percobaan top up Saldo driver — kunci idempotensi UI yang STABIL
// per percobaan yang sama (paket bug sedang T Driver, 12 Des 2026).
//
// Bug lama: TopUpPanel membuat kunci idempotensi BARU pada setiap
// klik submit. Bila respons hilang di jaringan padahal server sudah
// mendebit Saldo akun, retry driver memakai kunci baru sehingga
// server menganggapnya top up baru -> debit dua kali.
//
// Aturan modul ini:
//   - Satu percobaan = satu nominal. keyFor(amount) mengembalikan
//     kunci yang sama selama nominalnya sama, berapa kali pun
//     di-retry (klik ulang, gagal jaringan, saldo kurang, dst.).
//   - Nominal BERUBAH -> kunci baru untuk nominal itu (kunci lama
//     terikat nominal lama; memakainya untuk nominal lain akan
//     ditolak server sebagai IDEMPOTENCY_CONFLICT). Kunci per
//     nominal diingat sampai ada yang sukses: mengubah nominal lalu
//     kembali ke nominal semula memakai kunci semula lagi — pilihan
//     paling aman, karena percobaan lama mungkin sudah tercatat di
//     server walau responsnya tidak sampai.
//   - clear() sesudah SUKSES (atau konflik kunci yang sudah pasti
//     tercatat dengan nominal lain) -> submit berikutnya, walau
//     nominalnya sama, adalah percobaan baru dengan kunci baru.
//   - begin()/end() kunci sinkron anti klik-ganda: begin() kedua
//     saat proses berjalan mengembalikan false, tanpa menunggu
//     render ulang tombol disabled.
//
// Modul MURNI (tanpa React) supaya teruji node:
// scripts/test-driver-money-amount.mjs. UI menyimpannya di useRef
// selama panel top up hidup; tombol/input/back dikunci selama
// proses supaya panel tidak ditinggal di tengah jalan.

function defaultGenerateKey() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `topup-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createTopupAttempt({ generateKey = defaultGenerateKey } = {}) {
  const keysByAmount = new Map(); // amount -> key, sampai ada sukses
  let lastAmount = null;
  let inFlight = false;
  return {
    // Kunci untuk nominal ini: stabil untuk nominal yang sama dan
    // belum dibersihkan sesudah sukses; nominal lain kunci lain.
    keyFor(amount) {
      if (!keysByAmount.has(amount)) keysByAmount.set(amount, generateKey());
      lastAmount = amount;
      return keysByAmount.get(amount);
    },
    // Percobaan terakhir yang diminta kuncinya, untuk uji/debug.
    peek() {
      return lastAmount == null
        ? null
        : { amount: lastAmount, key: keysByAmount.get(lastAmount) };
    },
    // Panggil HANYA sesudah sukses terkonfirmasi (termasuk replay
    // idempoten dari server) atau konflik kunci, untuk nominal itu
    // saja: sukses nominal A tidak menyelesaikan percobaan nominal B
    // yang responsnya mungkin hilang, jadi kunci B tetap dipegang.
    // Kegagalan jaringan dan penolakan yang belum tercatat TIDAK
    // membersihkan kunci. Tanpa argumen = reset semua (uji saja).
    clear(amount) {
      if (amount == null) {
        keysByAmount.clear();
        lastAmount = null;
        return;
      }
      keysByAmount.delete(amount);
      if (lastAmount === amount) lastAmount = null;
    },
    // Kunci sinkron selama satu submit berjalan.
    begin() {
      if (inFlight) return false;
      inFlight = true;
      return true;
    },
    end() {
      inFlight = false;
    },
    isInFlight() {
      return inFlight;
    },
  };
}
