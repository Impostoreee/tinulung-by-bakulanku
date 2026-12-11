// GET /api/tinulung/admin/payouts — admin only.
// Daftar permintaan penarikan saldo driver.
// ?status=REQUESTED|PAID|REJECTED|ALL (default REQUESTED), ?page=&limit=
// Setiap baris menyertakan nama/HP/kendaraan driver (JOIN).
import {
  ok,
  fail,
  pagination,
  pageMeta,
  maskPhone,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

export function serializePayoutAdmin(row) {
  if (!row) return null;
  return {
    id: row.id,
    driver_id: row.driver_id,
    driver_name: row.driver_name ?? null,
    driver_phone: maskPhone(row.driver_phone),
    driver_vehicle: [row.driver_vehicle_brand, row.driver_vehicle_plate]
      .filter(Boolean)
      .join(" · "),
    amount: Number(row.amount) || 0,
    bank_name: row.bank_name ?? null,
    account_number: row.account_number ?? null,
    account_holder: row.account_holder ?? null,
    status: row.status ?? null,
    admin_note: row.admin_note ?? null,
    requested_at: row.requested_at ?? null,
    reviewed_at: row.reviewed_at ?? null,
  };
}

const PAYOUT_COLUMNS = `p.*, d.name AS driver_name, d.phone AS driver_phone,
  d.vehicle_brand AS driver_vehicle_brand, d.vehicle_plate AS driver_vehicle_plate
  FROM tinulung_driver_payouts p
  JOIN tinulung_drivers d ON d.id = p.driver_id`;

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const status = (params.get("status") || "REQUESTED").toUpperCase();
  const { page, limit, offset } = pagination(params);
  if (!["REQUESTED", "PAID", "REJECTED", "ALL"].includes(status)) {
    return fail(
      serverErr(lang, "srv.admin.payouts_status_invalid"),
      400,
      "INVALID_STATUS",
    );
  }
  const where = status === "ALL" ? "" : "WHERE p.status = $1";
  const values = status === "ALL" ? [] : [status];
  try {
    const [totalRes, rowsRes] = await Promise.all([
      query(
        `SELECT COUNT(*)::int AS total FROM tinulung_driver_payouts p ${where}`,
        values,
      ),
      query(
        `SELECT ${PAYOUT_COLUMNS} ${where}
          ORDER BY p.requested_at DESC
          LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      ),
    ]);
    return ok({
      payouts: rowsRes.rows.map(serializePayoutAdmin),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
