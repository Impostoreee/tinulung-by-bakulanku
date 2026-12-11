// GET /api/tinulung/admin/reports/export — admin only.
// Unduh rekap harian sebagai CSV (text/csv, attachment).
// ?from=YYYY-MM-DD&to=YYYY-MM-DD — aturan rentang sama seperti
// /reports/summary (default 30 hari terakhir, maks 90 hari).
// Baris per hari (tanggal ISO, order, selesai, batal, pendapatan,
// biaya jasa, bagian driver, komisi merchant) + baris TOTAL di akhir.
// Biaya jasa = entri APP_FEE NET (lihat summary); bagian driver =
// SUM credit DRIVER_PAYABLE ref_type PAYMENT (rumus yang sama dengan
// ubin). Komisi merchant = SUM credit-debit PLATFORM ref_type
// MERCHANT_COMMISSION dan merupakan RINCIAN pendapatan platform
// (sudah termasuk di kolom pendapatan, bukan tambahan) — kolomnya
// ditaruh di akhir supaya kolom lama tidak bergeser.
// Tanggal di CSV tetap ISO supaya gampang diolah (spreadsheet).
import { fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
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
    const { rows } = await query(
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
    );
    const lines = ["Tanggal,Order,Selesai,Batal,Pendapatan platform (Rp),Biaya jasa aplikasi (Rp),Bagian driver (Rp),Komisi merchant termasuk di pendapatan platform (Rp)"];
    let tOrders = 0;
    let tCompleted = 0;
    let tCancelled = 0;
    let tRevenue = 0;
    let tAppFees = 0;
    let tDriverShare = 0;
    let tMerchantCommission = 0;
    for (const r of rows) {
      const date =
        r.date instanceof Date
          ? r.date.toISOString().slice(0, 10)
          : String(r.date).slice(0, 10);
      const orders = Number(r.orders) || 0;
      const completed = Number(r.completed) || 0;
      const cancelled = Number(r.cancelled) || 0;
      const revenue = Number(r.revenue) || 0;
      const appFees = Number(r.app_fees) || 0;
      const driverShare = Number(r.driver_share) || 0;
      const merchantCommission = Number(r.merchant_commission) || 0;
      tOrders += orders;
      tCompleted += completed;
      tCancelled += cancelled;
      tRevenue += revenue;
      tAppFees += appFees;
      tDriverShare += driverShare;
      tMerchantCommission += merchantCommission;
      lines.push(`${date},${orders},${completed},${cancelled},${revenue},${appFees},${driverShare},${merchantCommission}`);
    }
    lines.push(`TOTAL,${tOrders},${tCompleted},${tCancelled},${tRevenue},${tAppFees},${tDriverShare},${tMerchantCommission}`);
    const csv = lines.join("\n") + "\n";
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="laporan-tinulung-${from}-${to}.csv"`,
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
