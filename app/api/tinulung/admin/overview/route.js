// GET /api/tinulung/admin/overview — ringkasan operasional admin,
// DIHITUNG DI SERVER (bukan dari 3 list di klien). Admin only.
// Semua angka berasal dari agregasi SQL; hari/bulan memakai WIB
// (Asia/Jakarta). TIDAK ADA data demo — angka 0 berarti 0.
//   orders_today: { total, by_status: {SEARCHING, ASSIGNED, ARRIVED,
//     IN_TRIP, COMPLETED, CANCELLED}, completed, cancelled }
//   orders_active: order yang sedang berjalan (4 status aktif)
//   drivers: { total, online, pending_verification, approved,
//     suspended, docs_pending_review }
//     (online = APPROVED + is_online; docs_pending_review = dokumen
//     TERBARU per driver+jenis yang masih PENDING)
//   sos_open: SOS status OPEN
//   platform: { revenue_today, revenue_total } dari akun PLATFORM
//     (SUM credit - debit; refund sudah mengurangi)
//   customers: { total, today }
//   wallets_total_balance: total saldo semua dompet pelanggan
//     (SUM akun CUSTOMER_WALLET:*)
import { ok, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

const ORDER_STATUSES = ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP", "COMPLETED", "CANCELLED"];
const ACTIVE_ORDER_STATUSES = ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"];

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  try {
    const [
      ordersToday,
      ordersActive,
      drivers,
      docsPending,
      sos,
      platform,
      customers,
      wallets,
    ] = await Promise.all([
      query(
        `SELECT status, COUNT(*)::int AS n FROM tinulung_orders
          WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'
          GROUP BY status`,
      ),
      query(
        `SELECT COUNT(*)::int AS n FROM tinulung_orders
          WHERE status = ANY($1::text[])`,
        [ACTIVE_ORDER_STATUSES],
      ),
      query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'APPROVED' AND is_online)::int AS online,
           COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending_verification,
           COUNT(*) FILTER (WHERE status = 'APPROVED')::int AS approved,
           COUNT(*) FILTER (WHERE status = 'SUSPENDED')::int AS suspended
           FROM tinulung_drivers`,
      ),
      // Dokumen TERBARU per (driver, jenis) yang masih PENDING.
      query(
        `SELECT COUNT(*)::int AS n FROM (
           SELECT DISTINCT ON (driver_id, doc_type) status
             FROM tinulung_driver_documents
            ORDER BY driver_id, doc_type, created_at DESC
         ) latest WHERE status = 'PENDING'`,
      ),
      query(
        "SELECT COUNT(*)::int AS n FROM tinulung_sos_alerts WHERE status = 'OPEN'",
      ),
      query(
        `SELECT
           COALESCE(SUM(credit - debit) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'), 0)::bigint AS revenue_today,
           COALESCE(SUM(credit - debit), 0)::bigint AS revenue_total
           FROM tinulung_ledger_entries WHERE account = 'PLATFORM'`,
      ),
      query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta')::int AS today
           FROM tinulung_users WHERE role = 'CUSTOMER'`,
      ),
      query(
        `SELECT COALESCE(SUM(credit - debit), 0)::bigint AS total
           FROM tinulung_ledger_entries WHERE account LIKE 'CUSTOMER_WALLET:%'`,
      ),
    ]);

    const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
    let ordersTodayTotal = 0;
    for (const r of ordersToday.rows) {
      byStatus[r.status] = r.n;
      ordersTodayTotal += r.n;
    }
    const d = drivers.rows[0] ?? {};
    const p = platform.rows[0] ?? {};
    const c = customers.rows[0] ?? {};
    return ok({
      generated_at: new Date().toISOString(),
      timezone: "Asia/Jakarta",
      orders_today: {
        total: ordersTodayTotal,
        by_status: byStatus,
        completed: byStatus.COMPLETED,
        cancelled: byStatus.CANCELLED,
      },
      orders_active: ordersActive.rows[0]?.n ?? 0,
      drivers: {
        total: d.total ?? 0,
        online: d.online ?? 0,
        pending_verification: d.pending_verification ?? 0,
        approved: d.approved ?? 0,
        suspended: d.suspended ?? 0,
        docs_pending_review: docsPending.rows[0]?.n ?? 0,
      },
      sos_open: sos.rows[0]?.n ?? 0,
      platform: {
        revenue_today: Number(p.revenue_today ?? 0),
        revenue_total: Number(p.revenue_total ?? 0),
        currency: "IDR",
      },
      customers: {
        total: c.total ?? 0,
        today: c.today ?? 0,
      },
      wallets_total_balance: Number(wallets.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
