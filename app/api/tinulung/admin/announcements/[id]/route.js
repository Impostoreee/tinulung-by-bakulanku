// Admin — ubah/nonaktifkan pengumuman notifikasi (migrasi 053).
// PATCH { is_active } untuk menonaktifkan/mengaktifkan lagi; field
// lain (kategori/judul/isi/layanan/jendela) juga boleh diubah.
// Hanya admin.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import {
  serializeAnnouncement,
  validateAnnouncementInput,
} from "../../../../../lib/tinulung-announcements.js";

const COLUMNS =
  "id, category, title, body, service_label, starts_at, ends_at, is_active, created_at, updated_at";
const EDITABLE = ["category", "title", "body", "service_label", "starts_at", "ends_at", "is_active"];

export async function PATCH(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const { value, error } = validateAnnouncementInput(body, { partial: true });
  if (error) return fail(error, 400, "INVALID_ANNOUNCEMENT");
  const keys = EDITABLE.filter((k) => Object.prototype.hasOwnProperty.call(value, k));
  if (keys.length === 0) return fail("Tidak ada perubahan.", 400, "NO_CHANGES");
  try {
    const sets = keys.map((k, i) => `${k} = $${i + 2}`);
    const { rows } = await query(
      `UPDATE tinulung_announcements
          SET ${sets.join(", ")}, updated_at = now()
        WHERE id = $1
        RETURNING ${COLUMNS}`,
      [id, ...keys.map((k) => value[k])],
    );
    if (rows.length === 0) return fail("Pengumuman tidak ditemukan.", 404, "NOT_FOUND");
    return ok({ announcement: serializeAnnouncement(rows[0]) });
  } catch (err) {
    if (err.code === "42P01") {
      return fail("Tabel pengumuman belum ada — jalankan migrasi 053 dulu.", 503, "ANNOUNCEMENTS_UNAVAILABLE");
    }
    if (err.code === "22P02") return fail("Pengumuman tidak ditemukan.", 404, "NOT_FOUND");
    return dbErrorResponse(err, lang);
  }
}
