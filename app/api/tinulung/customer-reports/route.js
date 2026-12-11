// Laporan pelanggan — GET daftar laporan sendiri, POST buat laporan baru.
// Dipakai form di /tanya-jawab/laporan (11 Des 2026).
// Kategori: DRIVER (masalah driver/layanan), PAYMENT (pembayaran/saldo),
// APP (aplikasi/error), OTHER (lainnya). Order boleh ditautkan — HARUS
// milik pelapor (dicek ke tinulung_orders.customer_id), bila tidak
// ditolak. Pesan 10–2000 karakter (batas yang sama dengan CHECK di DB).
// Tanpa tabel (migrasi 028 belum dijalankan) -> 503 dengan pesan biasa.
import { ok, fail, readJson, dbErrorResponse } from "../../../lib/tinulung-helpers.js";
import { requireCustomer } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../lib/tinulung-gateway.js";

const CATEGORIES = new Set(["DRIVER", "PAYMENT", "APP", "OTHER"]);

function serializeReport(row) {
  if (!row) return null;
  return {
    id: row.id,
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
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT * FROM tinulung_customer_reports
        WHERE reporter_id = $1
        ORDER BY created_at DESC LIMIT 50`,
      [auth.user.id],
    );
    return ok({ reports: rows.map(serializeReport) });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail("Tabel laporan belum dibuat (migrasi 028 belum dijalankan).", 503, "REPORTS_TABLE_MISSING");
    }
    return dbErrorResponse(err);
  }
}

export async function POST(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const category = String(body.category ?? "").trim().toUpperCase();
  const message = String(body.message ?? "").trim();
  const orderId = body.order_id != null && String(body.order_id).trim() !== "" ? String(body.order_id).trim() : null;
  if (!CATEGORIES.has(category)) {
    return fail("Kategori laporan tidak valid.", 400, "INVALID_CATEGORY");
  }
  if (message.length < 10 || message.length > 2000) {
    return fail("Pesan laporan 10–2000 karakter.", 400, "INVALID_MESSAGE");
  }
  try {
    if (orderId) {
      const { rows } = await query(
        "SELECT id FROM tinulung_orders WHERE id = $1 AND customer_id = $2 LIMIT 1",
        [orderId, auth.user.id],
      );
      if (rows.length === 0) {
        return fail("Order tidak ditemukan.", 404, "ORDER_NOT_FOUND");
      }
    }
    const { rows } = await query(
      `INSERT INTO tinulung_customer_reports
         (reporter_id, reporter_role, order_id, category, message, status)
       VALUES ($1, 'CUSTOMER', $2, $3, $4, 'OPEN')
       RETURNING *`,
      [auth.user.id, orderId, category, message],
    );
    return ok({ report: serializeReport(rows[0]) }, 201);
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail("Tabel laporan belum dibuat (migrasi 028 belum dijalankan).", 503, "REPORTS_TABLE_MISSING");
    }
    return dbErrorResponse(err);
  }
}
