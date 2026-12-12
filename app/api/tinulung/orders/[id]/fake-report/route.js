// POST /api/tinulung/orders/[id]/fake-report — driver melaporkan
// order palsu (keputusan Andrea 11 Des 2026 23:56 WIB). Hanya driver
// yang ditugaskan ke order itu (termasuk order yang baru batal).
// Laporan masuk = akun pelanggan pelaku diblokir OTOMATIS dan trip
// DIAKHIRI (order CANCELLED cancel_reason FAKE_ORDER, termasuk dari
// IN_TRIP; refund Saldo pola batal existing; tanpa potongan saldo
// driver) — klaster C poin 11-server. Idempoten per order+driver.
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
    const { report, alreadyReported, orderEnded, orderStatus, refunded } = await reportFakeOrder({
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
      message: serverErr(
        lang,
        orderEnded ? "srv.fake_order.reported_ended" : "srv.fake_order.reported",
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
