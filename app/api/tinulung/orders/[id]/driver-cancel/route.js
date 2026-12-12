// POST /api/tinulung/orders/[id]/driver-cancel — driver membatalkan
// order yang ditugaskan kepadanya SEBELUM IN_TRIP (klaster C poin
// 11-server, 12 Des 2026). Body: { reason } — alasan WAJIB.
// Hanya driver yang ditugaskan, hanya status ASSIGNED/ARRIVED.
// Perilaku: order KEMBALI ke SEARCHING dan dicarikan driver lain
// (tawaran lama dibersihkan; attempt driver pembatal ditandai
// REJECTED sehingga dispatch tidak menawari order yang sama lagi
// kepadanya — findEligibleDrivers mengecualikan driver yang sudah
// punya attempt untuk order itu). Pembayaran pelanggan TIDAK disentuh
// (order tetap hidup; Saldo tetap ditahan sampai selesai/batal).
// Sesudah IN_TRIP: ditolak 409 DRIVER_CANCEL_TOO_LATE — satu-satunya
// jalur mengakhiri trip berjalan adalah laporan fake-order.
// Bila migrasi 046 belum diterapkan (trigger transisi lama menolak
// ASSIGNED/ARRIVED -> SEARCHING): fallback jujur — order dibatalkan
// + refund pola existing, respons requeued=false, cancelled=true.
import {
  ok,
  fail,
  readJson,
  serializeOrder,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../../lib/tinulung-realtime.js";
import { requeueOrderAfterDriverCancel } from "../../../../../lib/tinulung-driver-requeue.js";
import { notifyNewOffer } from "../../../../../lib/tinulung-push.js";

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const { id } = await params;
  const body = await readJson(request);
  const reason = String(body.reason ?? "").trim().slice(0, 500);
  if (reason.length < 3) {
    return fail(serverErr(lang, "srv.driver_cancel.reason_required"), 400, "REASON_REQUIRED");
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [id],
      );
      const order = rows[0];
      // Bukan order driver ini = tidak ditemukan (pola fake-report).
      if (!order || String(order.driver_id) !== String(auth.driver.id)) {
        return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "ORDER_NOT_FOUND") };
      }
      // Requeue bersama (audit 11, tinulung-driver-requeue.js):
      // order kembali SEARCHING + ditawari driver lain; jalur
      // /cancel biasa oleh driver memakai fungsi yang sama.
      try {
        const r = await requeueOrderAfterDriverCancel(client, order, {
          driverId: auth.driver.id,
          reason,
        });
        return {
          data: {
            requeued: r.requeued,
            cancelled: r.cancelled,
            ...(r.cancelled ? { refunded: r.refunded } : {}),
            matched: r.matched,
            next_offer: r.next_offer,
            order: serializeOrder(r.order),
            message: serverErr(
              lang,
              r.requeued
                ? "srv.driver_cancel.requeued"
                : "srv.driver_cancel.cancelled_fallback",
            ),
          },
        };
      } catch (err) {
        if (err.code === "DRIVER_CANCEL_TOO_LATE") {
          return {
            error: fail(serverErr(lang, "srv.driver_cancel.too_late"), 409, err.code),
          };
        }
        if (err.code === "ORDER_NOT_CANCELLABLE") {
          return {
            error: fail(
              serverErr(lang, "srv.driver_cancel.not_cancellable", { status: order.status }),
              409,
              err.code,
            ),
          };
        }
        if (err.code === "VERSION_CONFLICT") {
          return {
            error: fail(serverErr(lang, "srv.order.changed_retry"), 409, err.code),
          };
        }
        throw err;
      }
    });
    if (result.error) return result.error;
    const changed = result.data?.order;
    if (changed) {
      await publishOrderEvent({
        orderId: id,
        event: "order:status",
        payload: {
          status: changed.status,
          version: changed.version ?? null,
          updated_at: changed.updated_at ?? null,
        },
      });
    }
    const nextOffer = result.data?.next_offer;
    if (nextOffer?.driver?.id && result.data?.order) {
      await notifyNewOffer({
        driverId: nextOffer.driver.id,
        order: result.data.order,
        attempt: nextOffer.attempt,
      });
    }
    return ok(result.data);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
