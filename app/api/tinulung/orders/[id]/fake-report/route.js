// POST /api/tinulung/orders/[id]/fake-report — driver melaporkan
// order palsu (hybrid, keputusan Diioskyy 1 Jan 2027 22.00 WIB).
// Hanya driver yang ditugaskan ke order itu (termasuk order yang
// baru batal). Trip DIAKHIRI (CANCELLED FAKE_ORDER, refund Saldo
// pola existing, tanpa potongan saldo driver). Laporan pertama:
// akun dibatasi sementara + review admin. Laporan kedua dari driver
// berbeda: blokir permanen. Idempoten per order+driver.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { reportFakeOrder, FAKE_ORDER_REASONS } from "../../../../../lib/tinulung-fake-order.js";
import { publishOrderEvent } from "../../../../../lib/tinulung-realtime.js";

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const { id } = await params;
  const body = await readJson(request);
  const reason = String(body.reason ?? "").trim().toUpperCase();
  const note = body.note ? String(body.note).trim().slice(0, 500) : null;
  if (!FAKE_ORDER_REASONS.includes(reason)) {
    return fail(serverErr(lang, "srv.fake_order.reason_required"), 400, "INVALID_REASON");
  }
  try {
    const { report, alreadyReported, orderEnded, orderStatus, refunded, action, restrictedUntil } = await reportFakeOrder({
      orderId: id,
      driverId: auth.user.driver_id,
      reason,
      note,
    });
    if (orderEnded && orderStatus === "CANCELLED") {
      // Beri tahu pelanggan order berakhir (best-effort, pola /cancel).
      await publishOrderEvent({
        orderId: id,
        event: "order:status",
        payload: { status: "CANCELLED" },
      });
    }
    return ok({
      report: { id: report.id, order_id: report.order_id, reason: report.reason, created_at: report.created_at },
      already_reported: alreadyReported,
      order_ended: orderEnded,
      order_status: orderStatus,
      refunded,
      action,
      restricted_until: restrictedUntil ? new Date(restrictedUntil).toISOString() : null,
      message: serverErr(
        lang,
        action === "BLOCK"
          ? (orderEnded ? "srv.fake_order.reported_ended" : "srv.fake_order.reported")
          : (orderEnded ? "srv.fake_order.reported_ended_review" : "srv.fake_order.reported_review"),
      ),
    }, alreadyReported ? 200 : 201);
  } catch (err) {
    if (err.code === "ORDER_NOT_FOUND") {
      return fail(serverErr(lang, "srv.order.not_found"), 404, "ORDER_NOT_FOUND");
    }
    if (err.code === "42P01" || err.code === "42703") {
      return fail(serverErr(lang, "srv.fake_order.unavailable"), 503, "FAKE_ORDER_UNAVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}
