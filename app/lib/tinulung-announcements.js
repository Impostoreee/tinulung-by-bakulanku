// Pengumuman notifikasi customer (migrasi 053, Andrea 18 Des 2026
// 18:51 WIB): kategori PROMO (diskon per layanan yang dibuat Andrea)
// dan INFO (perubahan biaya layanan, maintenance, update). Customer
// hanya membaca yang aktif dan dalam jendela tayang; menulis hanya
// admin (requireAdmin). Tidak ada pengumuman statis/karangan.

export const ANNOUNCEMENT_CATEGORIES = ["PROMO", "INFO"];

// Layanan yang boleh dikaitkan ke promo (label tampil apa adanya).
export const ANNOUNCEMENT_SERVICES = [
  "T-Bike",
  "T-Car",
  "T-Delivere",
  "T-Food",
  "T-Mart",
  "T-Shop",
];

export function serializeAnnouncement(row) {
  if (!row) return null;
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    body: row.body,
    service_label: row.service_label ?? null,
    starts_at: row.starts_at ?? null,
    ends_at: row.ends_at ?? null,
    is_active: Boolean(row.is_active),
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

// Validasi input admin. Mengembalikan { value } atau { error }.
export function validateAnnouncementInput(body, { partial = false } = {}) {
  const out = {};
  const has = (k) => body && Object.prototype.hasOwnProperty.call(body, k);

  if (!partial || has("category")) {
    const category = String(body?.category || "").trim().toUpperCase();
    if (!ANNOUNCEMENT_CATEGORIES.includes(category)) {
      return { error: "Kategori harus PROMO atau INFO." };
    }
    out.category = category;
  }
  if (!partial || has("title")) {
    const title = String(body?.title || "").trim();
    if (title.length < 3 || title.length > 120) {
      return { error: "Judul wajib 3–120 karakter." };
    }
    out.title = title;
  }
  if (!partial || has("body")) {
    const text = String(body?.body || "").trim();
    if (text.length < 3 || text.length > 1000) {
      return { error: "Isi pengumuman wajib 3–1000 karakter." };
    }
    out.body = text;
  }
  if (has("service_label")) {
    const svc = body.service_label ? String(body.service_label).trim() : null;
    if (svc && !ANNOUNCEMENT_SERVICES.includes(svc)) {
      return { error: "Layanan terkait tidak dikenal." };
    }
    out.service_label = svc;
  } else if (!partial) {
    out.service_label = null;
  }
  for (const key of ["starts_at", "ends_at"]) {
    if (has(key)) {
      const raw = body[key] ? String(body[key]).trim() : null;
      if (raw && Number.isNaN(Date.parse(raw))) {
        return { error: `Tanggal ${key} tidak valid.` };
      }
      out[key] = raw ? new Date(raw).toISOString() : null;
    } else if (!partial) {
      out[key] = null;
    }
  }
  if (out.starts_at && out.ends_at && out.ends_at <= out.starts_at) {
    return { error: "Tanggal berakhir harus sesudah tanggal mulai." };
  }
  if (has("is_active")) {
    out.is_active = Boolean(body.is_active);
  } else if (!partial) {
    out.is_active = true;
  }
  return { value: out };
}
