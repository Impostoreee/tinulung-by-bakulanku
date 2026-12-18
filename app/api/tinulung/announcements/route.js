// GET /api/tinulung/announcements — pengumuman notifikasi customer
// kategori PROMO/INFO yang dibuat admin (migrasi 053, Andrea 18 Des
// 2026). Hanya yang aktif dan dalam jendela tayang, terbaru dulu.
// Auth: sesi CUSTOMER. ?category=PROMO|INFO opsional.
import { ok, fail, dbErrorResponse } from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { requireCustomer } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";
import {
  ANNOUNCEMENT_CATEGORIES,
  serializeAnnouncement,
} from "../../../lib/tinulung-announcements.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const category = (new URL(request.url).searchParams.get("category") || "")
    .trim()
    .toUpperCase();
  if (category && !ANNOUNCEMENT_CATEGORIES.includes(category)) {
    return fail("Kategori harus PROMO atau INFO.", 400, "INVALID_CATEGORY");
  }
  try {
    const values = [];
    let categorySql = "";
    if (category) {
      values.push(category);
      categorySql = `AND category = $${values.length}`;
    }
    const { rows } = await query(
      `SELECT id, category, title, body, service_label, starts_at,
              ends_at, is_active, created_at, updated_at
         FROM tinulung_announcements
        WHERE is_active = true
          AND (starts_at IS NULL OR starts_at <= now())
          AND (ends_at IS NULL OR ends_at >= now())
          ${categorySql}
        ORDER BY created_at DESC
        LIMIT 50`,
      values,
    );
    return ok({ announcements: rows.map(serializeAnnouncement) });
  } catch (err) {
    // Tabel belum ada (migrasi 053 belum jalan): jujur kosong,
    // bukan error yang mengusir pelanggan.
    if (err.code === "42P01") return ok({ announcements: [] });
    return dbErrorResponse(err, lang);
  }
}
