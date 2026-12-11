// GET /api/tinulung/admin/reports/summary — admin only.
// Rekap order + pendapatan per rentang tanggal (WIB).
// ?from=YYYY-MM-DD&to=YYYY-MM-DD (default 30 hari terakhir;
// rentang maks 90 hari, lebih -> 400).
//   totals: { orders, completed, cancelled, revenue_platform,
//             driver_share, app_fees, merchant_commission }
//   daily: [{ date, orders, completed, cancelled, revenue,
//             app_fees, driver_share, merchant_commission }]
// Definisi:
//   revenue_platform = PLATFORM net (SUM credit-debit akun PLATFORM),
//     sama seperti overview.
//   driver_share = SUM credit akun DRIVER_PAYABLE:* ref_type PAYMENT
//     (rumus yang sama dipakai totals maupun per hari, supaya konsisten
//     dengan ubin BAGIAN DRIVER; pembalikan refund memakai ref_type
//     REFUND sehingga tidak masuk ke angka ini).
//   app_fees = biaya jasa aplikasi NET pada rentang (SUM credit-debit
//     akun PLATFORM ref_type APP_FEE, dikurangi pembalikan refund
//     idempotency refund:<id>:appfee). Sejak 11 Des 2026 pembayaran
//     Saldo mencatat biaya jasa sebagai entri PLATFORM terpisah
//     (ref_type APP_FEE), jadi angka ini bisa dihitung bersih;
//     order yang dibayar SEBELUM pemisahan tidak punya entri APP_FEE
//     (biaya jasanya tetap tercampur di komisi lama).
//   merchant_commission = komisi merchant NET pada rentang (SUM
//     credit-debit akun PLATFORM ref_type MERCHANT_COMMISSION).
//     PENTING: ini RINCIAN dari revenue_platform, BUKAN tambahan —
//     revenue_platform menjumlah SEMUA entri PLATFORM, jadi kredit
//     MERCHANT_COMMISSION sudah termasuk di dalamnya sejak pertama
//     dicatat. Angka lama tidak berubah; jangan jumlahkan keduanya.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

const MAX_DAYS = 90;

function todayWib() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parseRange(params) {
  const to = params.get("to") || todayWib();
  const fromParam = params.get("from");
  const from =
    fromParam ||
    new Date(new Date(`${to}T00:00:00Z`).getTime() - 29 * 86400000)
      .toISOString()
      .slice(0, 10);
  if (!isValidDate(from) || !isValidDate(to)) return { error: "INVALID_DATE" };
  const days =
    Math.round(
      (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000,
    ) + 1;
  if (days < 1) return { error: "INVALID_RANGE" };
  if (days > MAX_DAYS) return { error: "RANGE_TOO_LONG" };
  return { from, to };
}

const DAY_KEY = `(created_at AT TIME ZONE 'Asia/Jakarta')::date`;

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const range = parseRange(params);
  if (range.error) {
    const key =
      range.error === "RANGE_TOO_LONG"
        ? "srv.admin.report_range_too_long"
        : "srv.admin.report_date_invalid";
    return fail(serverErr(lang, key), 400, range.error);
  }
  const { from, to } = range;
  try {
    const [ordersRes, platformRes, driverRes, appFeesRes, merchantCommissionRes, dailyRes] = await Promise.all([
      query(
        `SELECT COUNT(*)::int AS orders,
                COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
                COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled
           FROM tinulung_orders
          WHERE ${DAY_KEY} BETWEEN $1 AND $2`,
        [from, to],
      ),
      query(
        `SELECT COALESCE(SUM(credit - debit), 0)::bigint AS revenue
           FROM tinulung_ledger_entries
          WHERE account = 'PLATFORM' AND ${DAY_KEY} BETWEEN $1 AND $2`,
        [from, to],
      ),
      query(
        `SELECT COALESCE(SUM(credit), 0)::bigint AS driver_share
           FROM tinulung_ledger_entries
          WHERE account LIKE 'DRIVER_PAYABLE:%' AND ref_type = 'PAYMENT'
            AND ${DAY_KEY} BETWEEN $1 AND $2`,
        [from, to],
      ),
      // Biaya jasa NET: kredit APP_FEE dikurangi pembalikan refund
      // (entri REFUND dengan idempotency refund:<id>:appfee).
      query(
        `SELECT COALESCE(SUM(credit - debit), 0)::bigint AS app_fees
           FROM tinulung_ledger_entries
          WHERE account = 'PLATFORM'
            AND (ref_type = 'APP_FEE' OR idempotency_key LIKE 'refund:%:appfee')
            AND ${DAY_KEY} BETWEEN $1 AND $2`,
        [from, to],
      ),
      // Komisi merchant NET (rincian revenue_platform, lihat header).
      query(
        `SELECT COALESCE(SUM(credit - debit), 0)::bigint AS merchant_commission
           FROM tinulung_ledger_entries
          WHERE account = 'PLATFORM' AND ref_type = 'MERCHANT_COMMISSION'
            AND ${DAY_KEY} BETWEEN $1 AND $2`,
        [from, to],
      ),
      query(
        `SELECT gs.d::date AS date,
                COALESCE(o.orders, 0)::int AS orders,
                COALESCE(o.completed, 0)::int AS completed,
                COALESCE(o.cancelled, 0)::int AS cancelled,
                COALESCE(p.revenue, 0)::bigint AS revenue,
                COALESCE(f.app_fees, 0)::bigint AS app_fees,
                COALESCE(sh.driver_share, 0)::bigint AS driver_share,
                COALESCE(mc.merchant_commission, 0)::bigint AS merchant_commission
           FROM generate_series($1::date, $2::date, interval '1 day') AS gs(d)
           LEFT JOIN (
             SELECT ${DAY_KEY} AS d, COUNT(*)::int AS orders,
                    COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
                    COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled
               FROM tinulung_orders
              WHERE ${DAY_KEY} BETWEEN $1 AND $2
              GROUP BY d
           ) o ON o.d = gs.d::date
           LEFT JOIN (
             SELECT ${DAY_KEY} AS d, SUM(credit - debit)::bigint AS revenue
               FROM tinulung_ledger_entries
              WHERE account = 'PLATFORM' AND ${DAY_KEY} BETWEEN $1 AND $2
              GROUP BY d
           ) p ON p.d = gs.d::date
           LEFT JOIN (
             SELECT ${DAY_KEY} AS d, SUM(credit - debit)::bigint AS app_fees
               FROM tinulung_ledger_entries
              WHERE account = 'PLATFORM'
                AND (ref_type = 'APP_FEE' OR idempotency_key LIKE 'refund:%:appfee')
                AND ${DAY_KEY} BETWEEN $1 AND $2
              GROUP BY d
           ) f ON f.d = gs.d::date
           LEFT JOIN (
             SELECT ${DAY_KEY} AS d, SUM(credit)::bigint AS driver_share
               FROM tinulung_ledger_entries
              WHERE account LIKE 'DRIVER_PAYABLE:%' AND ref_type = 'PAYMENT'
                AND ${DAY_KEY} BETWEEN $1 AND $2
              GROUP BY d
           ) sh ON sh.d = gs.d::date
           LEFT JOIN (
             SELECT ${DAY_KEY} AS d, SUM(credit - debit)::bigint AS merchant_commission
               FROM tinulung_ledger_entries
              WHERE account = 'PLATFORM' AND ref_type = 'MERCHANT_COMMISSION'
                AND ${DAY_KEY} BETWEEN $1 AND $2
              GROUP BY d
           ) mc ON mc.d = gs.d::date
          ORDER BY gs.d`,
        [from, to],
      ),
    ]);
    const o = ordersRes.rows[0] ?? {};
    return ok({
      from,
      to,
      totals: {
        orders: Number(o.orders) || 0,
        completed: Number(o.completed) || 0,
        cancelled: Number(o.cancelled) || 0,
        revenue_platform: Number(platformRes.rows[0]?.revenue) || 0,
        driver_share: Number(driverRes.rows[0]?.driver_share) || 0,
        app_fees: Number(appFeesRes.rows[0]?.app_fees) || 0,
        merchant_commission:
          Number(merchantCommissionRes.rows[0]?.merchant_commission) || 0,
      },
      daily: dailyRes.rows.map((r) => ({
        date:
          r.date instanceof Date
            ? r.date.toISOString().slice(0, 10)
            : String(r.date).slice(0, 10),
        orders: Number(r.orders) || 0,
        completed: Number(r.completed) || 0,
        cancelled: Number(r.cancelled) || 0,
        revenue: Number(r.revenue) || 0,
        app_fees: Number(r.app_fees) || 0,
        driver_share: Number(r.driver_share) || 0,
        merchant_commission: Number(r.merchant_commission) || 0,
      })),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
