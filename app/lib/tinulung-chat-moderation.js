// Moderasi chat order driver–penumpang (Andrea, 11 Des 2026).
// Modul MURNI — tanpa dependensi Node — dipakai server (POST
// /orders/[id]/chat) DAN klien (OrderChat.jsx) supaya aturan yang
// ditegakkan sama di kedua sisi.
//
// ATURAN 1 — nomor telepon dilarang dalam format apa pun:
//   "(nol816699393)", "08 16 699 393", "+62 816-699-393" → diblokir.
//   Kata bilangan Indonesia dinormalisasi jadi digit, lalu dicari
//   rangkaian digit yang tersambung (boleh dipisah spasi/titik/strip/
//   kurung/garis miring/plus). Rangkaian ≥9 digit = nomor telepon.
//   Yang TIDAK diblokir: harga (Rp18.000 = 5 digit), plat (4 digit),
//   tanggal (11-12-2026 = 8 digit), alamat, ID order (UUID penuh
//   dikosongkan dulu supaya segmen heksanya tidak salah hitung).
//   Batas: nomor yang dipisah koma ("0816, 699, 393") tidak tertangkap
//   — koma sengaja bukan pemisah, supaya alamat + tanggal ("No. 123,
//   11 Desember 2026") tidak salah diblokir. Isi foto tidak bisa
//   diperiksa otomatis (tidak ada layanan moderasi eksternal).
//
// ATURAN 2 — kata terlarang (rasis, kata kotor, pelecehan), Indonesia
//   + Inggris; dicocokkan per kata (bukan substring) supaya "asu"
//   tidak memblokir "asuransi" dan "nol" tidak memblokir "teknologi".
//   Dicek juga versi leet-speak sederhana (4→a, 0→o, dst.).

// ---- Kata bilangan Indonesia → digit ----
const NUMBER_WORDS = {
  nol: "0",
  kosong: "0",
  satu: "1",
  dua: "2",
  tiga: "3",
  empat: "4",
  lima: "5",
  enam: "6",
  tujuh: "7",
  delapan: "8",
  sembilan: "9",
};

// Kata bilangan hanya diganti bila tidak menempel pada huruf lain —
// "nol" di "(nol816699393)" kena (didahului "(" dan diikuti "8"),
// tapi "nol" di "teknologi" dan "satu" di "kesatuan" tidak kena.
// Tanpa lookbehind (belum didukung Safari lama): karakter sebelum
// kata ikut ditangkap lalu dikembalikan lewat $1; lookahead didukung
// semua browser modern.
const NUMBER_WORD_PATTERN = new RegExp(
  `(^|[^a-zA-Z])(${Object.keys(NUMBER_WORDS).join("|")})(?=[^a-zA-Z]|$)`,
  "gi",
);

export function normalizeNumberWords(text) {
  return String(text || "").replace(
    NUMBER_WORD_PATTERN,
    (m, pre, word) => pre + NUMBER_WORDS[word.toLowerCase()],
  );
}

// UUID penuh (ID order) — dikosongkan dulu supaya segmen terakhirnya
// yang 12 digit tidak disangka nomor telepon.
const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// Rangkaian digit yang boleh disambung pemisah (spasi, titik, strip,
// kurung, garis miring, plus). Koma sengaja TIDAK termasuk — lihat
// catatan di atas.
const DIGIT_RUN_PATTERN = /[0-9]+(?:[ \t.\-()/+]+[0-9]+)*/g;

export const PHONE_MIN_DIGITS = 9;

export function containsPhoneNumber(text) {
  if (!text) return false;
  let t = String(text).toLowerCase();
  t = t.replace(UUID_PATTERN, " ");
  t = normalizeNumberWords(t);
  const runs = t.match(DIGIT_RUN_PATTERN) || [];
  return runs.some(
    (run) => run.replace(/[^0-9]/g, "").length >= PHONE_MIN_DIGITS,
  );
}

// ---- Kata terlarang: rasis, kata kotor, pelecehan ----
// Daftar kurasi — bisa ditambah Andrea lewat permintaan. Kata dicocokkan
// per token, bukan substring.
export const BANNED_WORDS = [
  // Indonesia — kata kotor / makian
  "anjing",
  "bangsat",
  "bajingan",
  "brengsek",
  "tolol",
  "goblok",
  "bego",
  "dongo",
  "idiot",
  "bloon",
  "kampret",
  "jancuk",
  "jancok",
  "asu",
  "babi",
  "monyet",
  "keparat",
  "sialan",
  "bedebah",
  "kampang",
  "laknat",
  "tai",
  "taik",
  // Indonesia — pelecehan / seksual / SARA
  "ngentot",
  "kontol",
  "memek",
  "pepek",
  "jembot",
  "lonte",
  "pelacur",
  "sundal",
  "perek",
  "banci",
  "bencong",
  "homo",
  "kafir",
  "cebong",
  "cabul",
  "mesum",
  "ngewe",
  "wikwik",
  "sange",
  "colmek",
  // Inggris — kata kotor / pelecehan / rasis
  "fuck",
  "shit",
  "bitch",
  "bastard",
  "asshole",
  "dick",
  "cunt",
  "pussy",
  "whore",
  "slut",
  "nigger",
  "nigga",
  "faggot",
  "fag",
  "retard",
  "dumbass",
  "motherfucker",
  "bullshit",
  "cock",
];

const BANNED_SET = new Set(BANNED_WORDS);

// Akhiran yang masih dianggap kata yang sama: "anjingnya",
// "fucking", "bitches". Tanpa akhiran bebas — "asuransi" tidak
// berakhiran "asu" + akhiran yang dikenal, jadi lolos.
const BANNED_SUFFIXES = [
  "nya",
  "mu",
  "ku",
  "an",
  "in",
  "s",
  "es",
  "ing",
  "ed",
  "er",
  "ty",
  "y",
];

function tokenIsBanned(token) {
  if (BANNED_SET.has(token)) return true;
  for (const suf of BANNED_SUFFIXES) {
    if (token.length > suf.length + 2 && token.endsWith(suf)) {
      if (BANNED_SET.has(token.slice(0, -suf.length))) return true;
    }
  }
  return false;
}

const LEET_MAP = {
  0: "o",
  1: "i",
  3: "e",
  4: "a",
  5: "s",
  7: "t",
  "@": "a",
  $: "s",
};

function deleet(text) {
  return text.replace(/[013457@$]/g, (c) => LEET_MAP[c] || c);
}

export function containsBannedContent(text) {
  if (!text) return false;
  const lower = String(text).toLowerCase();
  // Cek teks asli + versi leet ("4njing" → "anjing").
  const variants = [lower, deleet(lower)];
  for (const variant of variants) {
    const tokens = variant.split(/[^a-z]+/).filter(Boolean);
    if (tokens.some(tokenIsBanned)) return true;
  }
  return false;
}

// Satu pintu moderasi teks chat. Kembalikan { ok, reason } dengan
// reason "phone" | "content" | null. Dipakai server (penegakan) dan
// klien (umpan balik instan sebelum kirim).
// Nama file lampiran ikut dimoderasi (audit 12 Des 2026): nomor HP /
// kata terlarang bisa diselipkan sebagai nama file
// ("081234567890.jpg", "anjing_buat_kamu.pdf") dan tampil ke lawan
// bicara. Ekstensi dibuang, pemisah _/-/. jadi spasi, lalu aturan
// yang sama dengan teks pesan.
export function moderateChatFileName(fileName) {
  const base = String(fileName || "")
    .split(/[\\/]/).pop()
    .replace(/\.[a-z0-9]{1,8}$/i, "")
    .replace(/[_\-.]+/g, " ")
    // Pola nama file kamera (IMG 20261212 1530, WA0001) bukan nomor
    // HP: buang tanggal YYYYMMDD + jam HHMM/HHMMSS yang menyertainya
    // dan penanda WAxxxx WhatsApp sebelum moderasi.
    .replace(/\b(19|20)\d{6}\b(\s+\d{4}(\d{2})?\b)?/g, " ")
    .replace(/\bWA\d{4}\b/gi, " ");
  return moderateChatMessage(base);
}

export function moderateChatMessage(text) {
  const body = String(text || "");
  if (containsPhoneNumber(body)) return { ok: false, reason: "phone" };
  if (containsBannedContent(body)) return { ok: false, reason: "content" };
  return { ok: true, reason: null };
}
