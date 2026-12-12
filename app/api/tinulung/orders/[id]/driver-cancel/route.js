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
// Bila migrasi 045 belum diterapkan (trigger transisi lama menolak
// ASSIGNED/ARRIVED -> SEARCHING): fallback jujur — order dibatalkan
// + refund pola existing, respons requeued=false, cancelled=true.
import {
  ok,
  fail,
  readJson,
  serializeOrder,
  writeStateLog,
  cancelOrderInTx,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../../lib/tinulung-realtime.js";
import { offerNextCandidate } from "../../../../../lib/tinulung-dispatch.js";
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
      if (order.status === "IN_TRIP") {
        return {
          error: fail(serverErr(lang, "srv.driver_cancel.too_late"), 409, "DRIVER_CANCEL_TOO_LATE"),
        };
      }
      if (!["ASSIGNED", "ARRIVED"].includes(order.status)) {
        return {
          error: fail(
            serverErr(lang, "srv.driver_cancel.not_cancellable", { status: order.status }),
            409,
            "ORDER_NOT_CANCELLABLE",
          ),
        };
      }

      // Bersihkan tawaran lama: attempt driver pembatal -> REJECTED
      // (pengecualian dispatch, tidak ditawari lagi), tawaran OFFERED
      // lain yang menggantung -> TIMEOUT.
      await client.query(
        `UPDATE tinulung_dispatch_attempts
            SET status = 'REJECTED', responded_at = now()
          WHERE order_id = $1 AND driver_id = $2 AND status = 'ACCEPTED'`,
        [order.id, auth.driver.id],
      );
      await client.query(
        `UPDATE tinulung_dispatch_attempts
            SET status = 'TIMEOUT', responded_at = now()
          WHERE order_id = $1 AND status = 'OFFERED'`,
        [order.id],
      );
      await client.query(
        `UPDATE tinulung_drivers SET last_idle_at = now(), updated_at = now()
          WHERE id = $1 AND is_online = true`,
        [auth.driver.id],
      );

      await client.query("SAVEPOINT driver_cancel_requeue");
      try {
        const updated = await client.query(
          `UPDATE tinulung_orders
              SET status = 'SEARCHING', driver_id = NULL,
                  version = version + 1, updated_at = now()
            WHERE id = $1 AND status = $2 AND driver_id = $3
            RETURNING *`,
          [order.id, order.status, auth.driver.id],
        );
        if (updated.rows.length === 0) {
          await client.query("ROLLBACK TO SAVEPOINT driver_cancel_requeue");
          await client.query("RELEASE SAVEPOINT driver_cancel_requeue");
          return {
            error: fail(serverErr(lang, "srv.order.changed_retry"), 409, "VERSION_CONFLICT"),
          };
        }
        await client.query("RELEASE SAVEPOINT driver_cancel_requeue");
        await writeStateLog(client, {
          order_id: order.id,
          from_status: order.status,
          to_status: "SEARCHING",
          actor_id: auth.driver.id,
          actor_role: "DRIVER",
          note: `Driver membatalkan sebelum berangkat: ${reason}. Order dicarikan driver lain.`,
        });
        const requeued = updated.rows[0];
        const next = await offerNextCandidate(client, requeued);
        return {
          data: {
            requeued: true,
            cancelled: false,
            matched: Boolean(next),
            next_offer: next ?? null,
            order: serializeOrder(requeued),
            message: serverErr(lang, "srv.driver_cancel.requeued"),
          },
        };
      } catch (err) {
        if (err.code !== "23514") throw err; // check_violation trigger transisi lama
        await client.query("ROLLBACK TO SAVEPOINT driver_cancel_requeue");
        await client.query("RELEASE SAVEPOINT driver_cancel_requeue");
        // Migrasi 045 belum jalan: order tidak bisa kembali SEARCHING.
        // Batalkan + refund pola existing supaya driver tetap bebas dan
        // pelanggan tidak menggantung — dilaporkan apa adanya.
        const { order: cancelled, refunded } = await cancelOrderInTx(
          client,
          order,
          { id: auth.driver.id, role: "DRIVER" },
          {
            cancelReason: "DRIVER_CANCEL",
            note: `Driver membatalkan sebelum berangkat: ${reason}.`,
          },
        );
        return {
          data: {
            requeued: false,
            cancelled: true,
            refunded,
            matched: false,
            next_offer: null,
            order: serializeOrder(cancelled),
            message: serverErr(lang, "srv.driver_cancel.cancelled_fallback"),
          },
        };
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
