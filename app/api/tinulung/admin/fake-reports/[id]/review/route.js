// Admin — review laporan fake order hybrid (migrasi 054).
// decision CONFIRM: blokir permanen akun + perangkat.
// decision DISMISS: batasan sementara terangkat, laporan tidak
// dihitung untuk kejadian berikutnya. Alasan wajib tercatat.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { reviewFakeOrderReport } from "../../../../../../lib/tinulung-fake-order.js";

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await params;
  const body = await readJson(request);
  try {
    const { report, alreadyReviewed } = await reviewFakeOrderReport({
      reportId: id,
      adminLabel: auth.user.email || auth.user.name || "admin",
      reason: body.reason,
      decision: body.decision,
    });
    return ok({
      reviewed: true,
      already_reviewed: alreadyReviewed,
      review_status: report.review_status,
    });
  } catch (err) {
    if (err.code === "INVALID_REASON" || err.code === "INVALID_DECISION") {
      return fail(serverErr(lang, "srv.fake_order.review_reason_required"), 400, err.code);
    }
    if (err.code === "REPORT_NOT_FOUND") {
      return fail(serverErr(lang, "srv.fake_order.report_not_found"), 404, "REPORT_NOT_FOUND");
    }
    if (err.code === "FAKE_ORDER_UNAVAILABLE" || err.code === "42P01" || err.code === "42703") {
      return fail(serverErr(lang, "srv.fake_order.unavailable"), 503, "FAKE_ORDER_UNAVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}
