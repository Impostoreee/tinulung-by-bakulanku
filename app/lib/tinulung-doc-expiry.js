// Masa berlaku dokumen driver (audit T Driver 11, 12 Des 2026).
//
// SIM + STNK WAJIB punya tanggal kedaluwarsa saat unggah dan saat
// review admin menyetujui; tanggal lampau ditolak. Dokumen lain
// (KTP/foto/SKCK) tetap boleh tanpa tanggal — bila tanggal dikirim,
// tetap divalidasi dan tidak boleh lampau.
//
// Tanggal diperlakukan inklusif dalam zona Asia/Jakarta: dokumen yang
// berakhir HARI INI (WIB) masih berlaku hari ini, berhenti besok.
// Kolom DB `expires_at` bertipe date; nilai yang disimpan selalu
// 'YYYY-MM-DD' supaya tidak bergeser zona.
//
// Dokumen lama SIM/STNK dengan expires_at NULL: masa tenggang
// expiry_grace_until (migrasi 052, 30 hari sejak migrasi) — dispatch /
// accept masih boleh selama tenggang, UI menampilkan prompt lengkapi.
// Tanpa tenggang (NULL) sesudah migrasi = tidak layak dispatch.
export const EXPIRY_REQUIRED_DOCS = ["SIM", "STNK"];
export const EXPIRY_REMINDER_DAYS = 30;

export function docRequiresExpiry(docType) {
  return EXPIRY_REQUIRED_DOCS.includes(String(docType ?? "").toUpperCase());
}

// Tanggal hari ini di Asia/Jakarta sebagai 'YYYY-MM-DD'.
export function jakartaToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// Normalisasi masukan tanggal: terima 'YYYY-MM-DD' atau ISO timestamp
// (diambil tanggal WIB-nya). Mengembalikan 'YYYY-MM-DD' atau null.
export function normalizeDocExpiryDate(raw) {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    // node-pg membaca kolom date sebagai tengah malam lokal server;
    // komponen UTC-nya adalah tanggal yang tersimpan.
    return raw.toISOString().slice(0, 10);
  }
  if (raw == null || String(raw).trim() === "") return null;
  const s = String(raw).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m && s.length === 10) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (
      d.getUTCFullYear() !== Number(m[1]) ||
      d.getUTCMonth() !== Number(m[2]) - 1 ||
      d.getUTCDate() !== Number(m[3])
    ) {
      return null;
    }
    return s;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return jakartaToday(d);
}

// Validasi masa berlaku satu dokumen.
// Mengembalikan { ok: true, expiresAt: 'YYYY-MM-DD'|null } atau
// { ok: false, code: 'EXPIRY_REQUIRED'|'EXPIRY_INVALID'|'EXPIRY_PAST' }.
export function validateDocExpiry(docType, raw, { now = new Date() } = {}) {
  const required = docRequiresExpiry(docType);
  if (raw == null || String(raw).trim() === "") {
    return required
      ? { ok: false, code: "EXPIRY_REQUIRED" }
      : { ok: true, expiresAt: null };
  }
  const expiresAt = normalizeDocExpiryDate(raw);
  if (!expiresAt) return { ok: false, code: "EXPIRY_INVALID" };
  if (expiresAt < jakartaToday(now)) return { ok: false, code: "EXPIRY_PAST" };
  return { ok: true, expiresAt };
}

// Keadaan masa berlaku untuk UI + kelayakan (murni, bisa diuji node).
// doc: { doc_type, expires_at, expiry_grace_until } (tanggal string /
// Date dari pg). Hasil:
//   state: 'none' (tidak wajib & tanpa tanggal) | 'missing' (wajib,
//   belum ada tanggal, masih tenggang) | 'missing_expired' (wajib,
//   belum ada tanggal, tenggang lewat/tidak ada) | 'expired' |
//   'expiring' (<= EXPIRY_REMINDER_DAYS) | 'ok'
//   eligible: boleh dispatch/accept dari sisi masa berlaku.
//   daysLeft: hari tersisa sampai expires_at (negatif = lewat).
export function docExpiryState(doc, { now = new Date() } = {}) {
  const today = jakartaToday(now);
  const expiresAt = normalizeDocExpiryDate(doc?.expires_at ?? null);
  const graceUntil = normalizeDocExpiryDate(doc?.expiry_grace_until ?? null);
  if (!expiresAt) {
    if (!docRequiresExpiry(doc?.doc_type)) {
      return { state: "none", eligible: true, daysLeft: null, expiresAt: null, graceUntil };
    }
    const inGrace = Boolean(graceUntil && graceUntil >= today);
    return {
      state: inGrace ? "missing" : "missing_expired",
      eligible: inGrace,
      daysLeft: null,
      expiresAt: null,
      graceUntil,
    };
  }
  const daysLeft = Math.round(
    (Date.parse(`${expiresAt}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000,
  );
  if (daysLeft < 0) return { state: "expired", eligible: false, daysLeft, expiresAt, graceUntil };
  if (daysLeft <= EXPIRY_REMINDER_DAYS) {
    return { state: "expiring", eligible: true, daysLeft, expiresAt, graceUntil };
  }
  return { state: "ok", eligible: true, daysLeft, expiresAt, graceUntil };
}

// SQL kelayakan masa berlaku untuk baris dokumen terbaru alias `latest`
// (dispatch + accept memakai potongan yang sama persis): tanggal belum
// lewat (inklusif hari ini WIB), ATAU dokumen tidak wajib-tanggal tanpa
// tanggal, ATAU SIM/STNK lama tanpa tanggal yang masih dalam tenggang.
export const DOC_EXPIRY_ELIGIBLE_SQL = `(
  latest.expires_at >= (now() AT TIME ZONE 'Asia/Jakarta')::date
  OR (latest.expires_at IS NULL AND latest.doc_type NOT IN ('SIM', 'STNK'))
  OR (latest.expires_at IS NULL
      AND latest.expiry_grace_until >= (now() AT TIME ZONE 'Asia/Jakarta')::date)
)`;
