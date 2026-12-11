// GET /api/tinulung/merchants/me/reports?merchant_id=&range=today|7d|30d
// Laporan penjualan satu outlet terpilih (Batch F Fase 3, MANAGER+
// lewat izin reports.view; STAFF 403). Rentang Asia/Jakarta,
// agregasi server dari snapshot order COMPLETED fase 2 (sebelum
// diskon, diskon promo, dibayar, komisi, bersih, Tunai vs Saldo,
// menu terlaris, per hari). merchant_id kosong = outlet pertama
// sesi; anti-IDOR outlet tanpa akses -> 404.
// &format=csv -> unduhan CSV laporan yang sama (text/csv).
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { requireMerchantPermission } from "../../../../../lib/tinulung-merchant-access.js";
import {
  MERCHANT_REPORT_RANGES,
  buildMerchantReport,
  merchantReportToCsv,
} from "../../../../../lib/tinulung-merchant-reports.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const range = String(params.get("range") || "7d").trim();
  if (!MERCHANT_REPORT_RANGES[range]) {
    return fail(serverErr(lang, "srv.merchant.report_range_invalid"), 400, "INVALID_RANGE");
  }
  try {
    const access = await requireMerchantPermission(
      auth.user, params.get("merchant_id") || null, "reports.view", { lang },
    );
    if (access.error) return access.error;
    const report = await buildMerchantReport(query, access.merchant.id, { range });
    if (params.get("format") === "csv") {
      const csv = merchantReportToCsv(report, lang);
      return new Response(`\uFEFF${csv}`, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            `attachment; filename="laporan-warung-${report.start_date}-${report.end_date}.csv"`,
        },
      });
    }
    return ok({ role: access.role, report });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
