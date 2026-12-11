// GET /api/tinulung/admin/customer-payouts — admin only.
// Daftar permintaan penarikan saldo pelanggan.
// ?status=PENDING|PAID|REJECTED|ALL (default PENDING), ?page=&limit=
// Setiap baris menyertakan nama/HP tersensor/email pelanggan (JOIN).
// Nomor rekening penuh hanya tampil di sini (admin) dan ke pelanggan
// pemiliknya — dibutuhkan admin untuk transfer manual.
import {
  ok,
  fail,
  pagination,
  pageMeta,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  CUSTOMER_PAYOUT_ADMIN_COLUMNS,
  serializeCustomerPayoutAdmin,
} from "../../../../lib/tinulung-customer-payouts.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const status = (params.get("status") || "PENDING").toUpperCase();
  const { page, limit, offset } = pagination(params);
  if (!["PENDING", "PAID", "REJECTED", "ALL"].includes(status)) {
    return fail(
      serverErr(lang, "srv.admin.customer_payouts_status_invalid"),
      400,
      "INVALID_STATUS",
    );
  }
  const where = status === "ALL" ? "" : "WHERE p.status = $1";
  const values = status === "ALL" ? [] : [status];
  try {
    const [totalRes, rowsRes] = await Promise.all([
      query(
        `SELECT COUNT(*)::int AS total FROM tinulung_customer_payouts p ${where}`,
        values,
      ),
      query(
        `SELECT ${CUSTOMER_PAYOUT_ADMIN_COLUMNS} ${where}
          ORDER BY p.created_at DESC
          LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      ),
    ]);
    return ok({
      payouts: rowsRes.rows.map(serializeCustomerPayoutAdmin),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
