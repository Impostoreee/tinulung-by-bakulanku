// Admin — daftar laporan pelanggan + ubah status (11 Des 2026).
// GET: semua laporan, terbaru dulu (filter ?status=OPEN|IN_PROGRESS|
// RESOLVED), maks 100. PATCH: { id, status } — status baru HARUS salah
// satu dari ketiganya. Nama + email pelapor ikut tampil (dari
// tinulung_users); nomor HP tidak ditampilkan di sini.
// Rute ini BARU dan terpisah dari /admin/reports (rekap order +
// pendapatan milik room Admin) — namanya customer-reports supaya
// tidak bentrok. Halaman: /admin/customer-reports.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../lib/tinulung-gateway.js";

const STATUSES = new Set(["OPEN", "IN_PROGRESS", "RESOLVED"]);

function serializeReport(row) {
  if (!row) return null;
  return {
    id: row.id,
    reporter_id: row.reporter_id,
    reporter_name: row.reporter_name ?? null,
    reporter_email: row.reporter_email ?? null,
    order_id: row.order_id ?? null,
    category: row.category,
    message: row.message,
    status: row.status,
    admin_note: row.admin_note ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const status = (new URL(request.url).searchParams.get("status") || "").trim().toUpperCase();
  try {
    const args = [];
    let where = "";
    if (STATUSES.has(status)) {
      where = "WHERE r.status = $1";
      args.push(status);
    }
    const { rows } = await query(
      `SELECT r.*, u.name AS reporter_name, u.email AS reporter_email
         FROM tinulung_customer_reports r
         LEFT JOIN tinulung_users u ON u.id = r.reporter_id
        ${where}
        ORDER BY r.created_at DESC LIMIT 100`,
      args,
    );
    return ok({ reports: rows.map(serializeReport) });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail("Tabel laporan belum dibuat (migrasi 028 belum dijalankan).", 503, "REPORTS_TABLE_MISSING");
    }
    return dbErrorResponse(err);
  }
}

export async function PATCH(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const id = String(body.id ?? "").trim();
  const status = String(body.status ?? "").trim().toUpperCase();
  if (!id) return fail("id laporan wajib diisi.", 400, "INVALID_BODY");
  if (!STATUSES.has(status)) return fail("Status laporan tidak valid.", 400, "INVALID_STATUS");
  try {
    const { rows } = await query(
      `UPDATE tinulung_customer_reports
          SET status = $2, updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id, status],
    );
    if (rows.length === 0) return fail("Laporan tidak ditemukan.", 404, "NOT_FOUND");
    return ok({ report: serializeReport(rows[0]) });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail("Tabel laporan belum dibuat (migrasi 028 belum dijalankan).", 503, "REPORTS_TABLE_MISSING");
    }
    return dbErrorResponse(err);
  }
}
