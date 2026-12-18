// Admin — pengumuman notifikasi customer PROMO/INFO (migrasi 053,
// Andrea 18 Des 2026). GET: semua pengumuman (termasuk nonaktif dan
// di luar jendela tayang) untuk dikelola. POST: buat pengumuman baru.
// Hanya admin (sesi PIN admin); tidak ada jalur publik untuk menulis.
import { ok, fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  serializeAnnouncement,
  validateAnnouncementInput,
} from "../../../../lib/tinulung-announcements.js";

const COLUMNS =
  "id, category, title, body, service_label, starts_at, ends_at, is_active, created_at, updated_at";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT ${COLUMNS} FROM tinulung_announcements
        ORDER BY created_at DESC LIMIT 200`,
    );
    return ok({ announcements: rows.map(serializeAnnouncement) });
  } catch (err) {
    if (err.code === "42P01") {
      return fail("Tabel pengumuman belum ada — jalankan migrasi 053 dulu.", 503, "ANNOUNCEMENTS_UNAVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const { value, error } = validateAnnouncementInput(body);
  if (error) return fail(error, 400, "INVALID_ANNOUNCEMENT");
  try {
    const { rows } = await query(
      `INSERT INTO tinulung_announcements
         (category, title, body, service_label, starts_at, ends_at, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${COLUMNS}`,
      [
        value.category,
        value.title,
        value.body,
        value.service_label,
        value.starts_at,
        value.ends_at,
        value.is_active,
      ],
    );
    return ok({ announcement: serializeAnnouncement(rows[0]) }, 201);
  } catch (err) {
    if (err.code === "42P01") {
      return fail("Tabel pengumuman belum ada — jalankan migrasi 053 dulu.", 503, "ANNOUNCEMENTS_UNAVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}
