// GET /api/tinulung/gateway-tips/by-merchant?merchant_order_id=TIP-...
// Cari order dari invoice tip QRIS — dipakai halaman Aktivitas supaya
// setelah pelanggan kembali dari halaman bayar Duitku
// (/dashboard/aktivitas?tip=TIP-...), detail order yang tip-nya baru
// dibayar langsung terbuka otomatis (11 Des 2026).
//
// Hanya pemilik tip yang boleh mencocokkan: baris tip dicari dari
// merchant_order_id, lalu customer_id-nya HARUS sama dengan pemanggil.
// Bukan milik pemanggil / tidak ada -> 404 yang sama (tidak bocor).
// Tanpa tabel (migrasi 025 belum dijalankan) -> 503 dengan pesan biasa.
import { fail, ok, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { requireCustomerOrDriver } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../lib/tinulung-gateway.js";

export async function GET(request) {
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const merchantOrderId = new URL(request.url).searchParams.get("merchant_order_id") || "";
  if (!merchantOrderId.startsWith("TIP-")) {
    return fail("merchant_order_id tip tidak valid.", 400, "INVALID_BODY");
  }
  try {
    const { rows } = await query(
      `SELECT order_id, customer_id, driver_id, amount, status
         FROM tinulung_gateway_tips WHERE merchant_order_id = $1 LIMIT 1`,
      [merchantOrderId],
    );
    const row = rows[0];
    if (!row || !auth.customer || row.customer_id !== auth.customer.id) {
      return fail("Tip tidak ditemukan.", 404, "NOT_FOUND");
    }
    return ok({ order_id: row.order_id, amount: row.amount, status: row.status });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail("Tabel pembayaran tip belum dibuat (migrasi 025 belum dijalankan).", 503, "GATEWAY_TIP_TABLE_MISSING");
    }
    return dbErrorResponse(err);
  }
}
