// GET /api/tinulung/admin/customers — admin only.
// Daftar pelanggan (tinulung_users role CUSTOMER).
// ?search= (cocok sebagian pada nama/HP/email, tanpa peka huruf),
// ?page=&limit=
// Per pelanggan: id, nama, HP tersensor, email, saldo dompet
// (SUM CUSTOMER_WALLET:<id>), jumlah order, total belanja (order
// COMPLETED, kolom total_fare), tanggal daftar, order terakhir.
import {
  ok,
  pagination,
  pageMeta,
  maskPhone,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const search = (params.get("search") || "").trim();
  const { page, limit, offset } = pagination(params);
  // customer_id di tinulung_orders bertipe text — cocokkan dengan
  // id user sebagai text.
  const searchSql = search
    ? `AND (u.name ILIKE $1 OR u.phone ILIKE $1 OR u.email ILIKE $1)`
    : "";
  const searchVal = search ? [`%${search}%`] : [];
  try {
    const [totalRes, rowsRes] = await Promise.all([
      query(
        `SELECT COUNT(*)::int AS total FROM tinulung_users u
          WHERE u.role = 'CUSTOMER' ${searchSql}`,
        searchVal,
      ),
      query(
        `SELECT u.id, u.name, u.email, u.phone, u.created_at,
                COALESCE((
                  SELECT SUM(credit - debit) FROM tinulung_ledger_entries
                   WHERE account = 'CUSTOMER_WALLET:' || u.id
                ), 0)::bigint AS wallet_balance,
                COALESCE((
                  SELECT COUNT(*) FROM tinulung_orders o
                   WHERE o.customer_id = u.id::text
                ), 0)::int AS orders_count,
                COALESCE((
                  SELECT SUM(total_fare) FROM tinulung_orders o
                   WHERE o.customer_id = u.id::text AND o.status = 'COMPLETED'
                ), 0)::bigint AS total_spent,
                (SELECT MAX(created_at) FROM tinulung_orders o
                  WHERE o.customer_id = u.id::text) AS last_order_at
           FROM tinulung_users u
          WHERE u.role = 'CUSTOMER' ${searchSql}
          ORDER BY u.created_at DESC
          LIMIT $${searchVal.length + 1} OFFSET $${searchVal.length + 2}`,
        [...searchVal, limit, offset],
      ),
    ]);
    return ok({
      customers: rowsRes.rows.map((r) => ({
        id: r.id,
        name: r.name ?? null,
        email: r.email ?? null,
        phone: maskPhone(r.phone),
        wallet_balance: Number(r.wallet_balance) || 0,
        orders_count: Number(r.orders_count) || 0,
        total_spent: Number(r.total_spent) || 0,
        created_at: r.created_at ?? null,
        last_order_at: r.last_order_at ?? null,
      })),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
