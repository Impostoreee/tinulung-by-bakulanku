// Kode ID driver yang ditampilkan ke manusia: TL-xxxx (perintah
// Andrea 12 Des 2026 — UUID internal terlalu panjang untuk ditampilkan).
// Penomoran URUT dari sequence DB (migrasi 049): driver pertama
// TL-0001, berikutnya TL-0002, dst. Unik (unique index), stabil
// (tersimpan di kolom tinulung_drivers.driver_code, tidak pernah
// berubah), dan bisa dipakai admin mencari driver. UUID tetap kunci
// internal database/API dan tidak ditampilkan ke driver.

export function formatDriverCode(n) {
  const num = Number(n);
  if (!Number.isInteger(num) || num < 1) return null;
  return `TL-${String(num).padStart(4, "0")}`;
}

// Normalisasi masukan pencarian admin: "tl-1", "TL0001", "TL-0001",
// "0001" -> "TL-0001". Bukan pola kode -> null (pencarian bebas).
export function normalizeDriverCodeInput(value) {
  const s = String(value ?? "").trim().toUpperCase().replace(/[\s_]+/g, "");
  const m = s.match(/^(?:TL-?)?(\d{1,10})$/);
  if (!m) return null;
  return formatDriverCode(Number(m[1]));
}

export function isDriverCode(value) {
  return /^TL-\d{4,}$/.test(String(value ?? "").trim().toUpperCase());
}
