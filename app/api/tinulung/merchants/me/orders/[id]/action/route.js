// POST /api/tinulung/merchants/me/orders/[id]/action — aksi warung
// atas order masuk (sesi MERCHANT, Batch C).
// Body: { action: "accept" | "preparing" | "ready" | "reject",
//         prep_minutes?: 5..120 (wajib untuk accept),
//         reason?: MENU_HABIS|WARUNG_TUTUP|TERLALU_RAMAI|LAINNYA
//                  (wajib untuk reject) }
//
// Aturan:
// - Anti-IDOR: order bukan outlet yang bisa diakses sesi -> 404
//   (Batch F: OWNER/MANAGER/STAFF outlet itu boleh beraksi; akses
//   dicek ke tabel staf di dalam transaksi, cabut = langsung
//   ditolak). Outlet SUSPENDED -> 403 (hanya boleh melihat).
// - accept: PENDING -> ACCEPTED + prep_minutes; hanya dalam jendela
//   respons (terjadwal: mulai 30 menit sebelum scheduled_at;
//   deadline lewat = order di-expire + 409).
// - preparing: ACCEPTED -> PREPARING.
// - ready: ACCEPTED/PREPARING -> READY, lalu dispatch driver
//   langsung dalam transaksi yang sama bila order SEARCHING (order
//   SCHEDULED yang waktunya sudah tiba diaktifkan dulu jadi
//   SEARCHING; yang belum tiba menunggu cron aktivasi + gerbang
//   dispatch). Push tawaran ke driver setelah commit.
// - reject: HANYA dari PENDING (order yang sudah diterima tidak
//   bisa dibatalkan warung sepihak) -> REJECTED + order dibatalkan
//   (refund Saldo + voucher kembali, cancelOrderInTx).
// - Semua transisi mengunci baris order (FOR UPDATE) dan memeriksa
//   status order masih SEARCHING/SCHEDULED.
//
// Respons: { order } bentuk serializeMerchantOrder; ready menambah
// { dispatch: { matched, attempt_id?, driver?, expires_at?,
//   reason? } }, reject menambah { refunded, promo_released }.
import {
  ok,
  fail,
  readJson,
  writeStateLog,
  cancelOrderInTx,
  dbErrorResponse,
} from "../../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../../../lib/tinulung-db.js";
import { offerNextCandidate, OFFER_TIMEOUT_SECONDS } from "../../../../../../../lib/tinulung-dispatch.js";
import { notifyNewOffer } from "../../../../../../../lib/tinulung-push.js";
import { publishOrderEvent } from "../../../../../../../lib/tinulung-realtime.js";
import {
  serializeMerchantOrder,
  expireMerchantPending,
  isValidMerchantAction,
  nextMerchantStatus,
  validatePrepMinutes,
  isValidRejectReason,
  canMerchantRespond,
  isMerchantPendingExpired,
} from "../../../../../../../lib/tinulung-merchant-orders.js";
import { resolveMerchantAccess, merchantLockedError } from "../../../../../../../lib/tinulung-merchant-access.js";

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const action = String(body.action ?? "").trim().toLowerCase();
  if (!isValidMerchantAction(action)) {
    return fail(
      serverErr(lang, "srv.merchant.order_action_invalid"),
      400,
      "INVALID_ACTION",
    );
  }
  const prepMinutes =
    action === "accept" ? validatePrepMinutes(body.prep_minutes) : null;
  if (action === "accept" && prepMinutes == null) {
    return fail(
      serverErr(lang, "srv.merchant.prep_minutes_invalid"),
      400,
      "INVALID_PREP_MINUTES",
    );
  }
  const reason =
    action === "reject" ? String(body.reason ?? "").trim().toUpperCase() : null;
  if (action === "reject" && !isValidRejectReason(reason)) {
    return fail(
      serverErr(lang, "srv.merchant.reject_reason_invalid"),
      400,
      "INVALID_REJECT_REASON",
    );
  }
  try {
    // Diisi di dalam transaksi, dipakai setelah commit (push driver
    // + event realtime tidak boleh menahan transaksi).
    let offered = null;
    let publish = null;
    const result = await withTransaction(async (client) => {
      const now = new Date();
      const { rows } = await client.query(
        `SELECT o.*, m.owner_user_id AS merchant_owner_user_id,
                m.status AS merchant_account_status
           FROM tinulung_orders o
           JOIN tinulung_food_merchants m ON m.id = o.merchant_id
          WHERE o.id = $1
          FOR UPDATE OF o`,
        [id],
      );
      const order = rows[0];
      const access = order
        ? await resolveMerchantAccess(auth.user, order.merchant_id, {
            queryFn: client.query.bind(client),
          })
        : null;
      if (!order || !access) {
        return {
          error: fail(serverErr(lang, "srv.merchant.order_not_found"), 404, "NOT_FOUND"),
        };
      }
      const locked = merchantLockedError(lang, order.merchant_account_status);
      if (locked) return { error: locked };
      // Deadline respons lewat: expire sekarang (batal + refund)
      // dalam transaksi ini juga, lalu jawab 409 — warung tidak bisa
      // lagi menerima order yang sudah kedaluwarsa.
      if (isMerchantPendingExpired(order, now)) {
        const { expired } = await expireMerchantPending(client, {
          orderId: order.id,
          now,
        });
        if (expired.length > 0) {
          publish = {
            status: "CANCELLED",
            merchant_status: "EXPIRED",
            version: expired[0].order?.version ?? null,
          };
        }
        return {
          error: fail(
            serverErr(lang, "srv.merchant.order_expired"),
            409,
            "MERCHANT_ORDER_EXPIRED",
          ),
        };
      }
      if (!["SEARCHING", "SCHEDULED"].includes(order.status)) {
        return {
          error: fail(
            serverErr(lang, "srv.merchant.order_not_active", { status: order.status }),
            409,
            "INVALID_STATUS",
          ),
        };
      }
      const nextStatus = nextMerchantStatus(order.merchant_status, action);
      if (!nextStatus) {
        return {
          error: fail(
            serverErr(lang, "srv.merchant.order_transition_invalid", {
              status: order.merchant_status ?? "-",
            }),
            409,
            "INVALID_TRANSITION",
          ),
        };
      }
      if (
        (action === "accept" || action === "reject") &&
        !canMerchantRespond(order, now)
      ) {
        return {
          error: fail(
            serverErr(lang, "srv.merchant.order_window_not_open"),
            409,
            "MERCHANT_WINDOW_NOT_OPEN",
          ),
        };
      }

      let updated = null;
      let extra = {};
      if (action === "accept") {
        const res = await client.query(
          `UPDATE tinulung_orders
              SET merchant_status = 'ACCEPTED',
                  merchant_prep_minutes = $2,
                  merchant_accepted_at = now(),
                  version = version + 1, updated_at = now()
            WHERE id = $1 AND merchant_status = 'PENDING'
            RETURNING *`,
          [order.id, prepMinutes],
        );
        updated = res.rows[0];
      } else if (action === "preparing") {
        const res = await client.query(
          `UPDATE tinulung_orders
              SET merchant_status = 'PREPARING',
                  merchant_preparing_at = now(),
                  version = version + 1, updated_at = now()
            WHERE id = $1 AND merchant_status = 'ACCEPTED'
            RETURNING *`,
          [order.id],
        );
        updated = res.rows[0];
      } else if (action === "reject") {
        const { order: cancelled, refunded, promo_released } =
          await cancelOrderInTx(client, order, {
            id: auth.user.id,
            role: "MERCHANT",
          });
        const res = await client.query(
          `UPDATE tinulung_orders
              SET merchant_status = 'REJECTED',
                  merchant_reject_reason = $2,
                  merchant_rejected_at = now(),
                  updated_at = now()
            WHERE id = $1 AND merchant_status = 'PENDING'
            RETURNING *`,
          [order.id, reason],
        );
        updated = res.rows[0] ?? cancelled;
        extra = { refunded, promo_released };
      } else if (action === "ready") {
        const res = await client.query(
          `UPDATE tinulung_orders
              SET merchant_status = 'READY',
                  merchant_ready_at = now(),
                  version = version + 1, updated_at = now()
            WHERE id = $1 AND merchant_status IN ('ACCEPTED', 'PREPARING')
            RETURNING *`,
          [order.id],
        );
        updated = res.rows[0];
        // Dispatch driver sekarang juga bila waktunya sudah tiba.
        // SCHEDULED yang scheduled_at-nya sudah lewat tapi cron
        // belum mengaktifkan: aktifkan di sini (state log SYSTEM,
        // pola cron) supaya driver tidak menunggu siklus cron
        // berikutnya. SCHEDULED yang belum tiba: dispatch ditahan,
        // cron aktivasi + gerbang dispatch yang menjaga.
        let dispatchOrder = updated;
        if (
          dispatchOrder.status === "SCHEDULED" &&
          dispatchOrder.scheduled_at &&
          new Date(dispatchOrder.scheduled_at) <= now
        ) {
          const act = await client.query(
            `UPDATE tinulung_orders
                SET status = 'SEARCHING', version = version + 1,
                    updated_at = now()
              WHERE id = $1 AND status = 'SCHEDULED'
              RETURNING *`,
            [order.id],
          );
          if (act.rows[0]) {
            dispatchOrder = act.rows[0];
            updated = act.rows[0];
            await writeStateLog(client, {
              order_id: order.id,
              from_status: "SCHEDULED",
              to_status: "SEARCHING",
              actor_id: null,
              actor_role: "SYSTEM",
              note: "Order terjadwal diaktifkan saat warung menandai siap (waktu tiba).",
            }).catch(() => {});
          }
        }
        const scheduledFuture =
          dispatchOrder.scheduled_at &&
          new Date(dispatchOrder.scheduled_at) > now;
        if (dispatchOrder.status === "SEARCHING" && !scheduledFuture) {
          const offer = await offerNextCandidate(client, dispatchOrder);
          if (offer) {
            offered = {
              driverId: offer.driver.id,
              order: dispatchOrder,
              attempt: offer.attempt,
            };
            extra = {
              dispatch: {
                matched: true,
                attempt_id: offer.attempt.id,
                driver: offer.driver,
                distance_meters: offer.distance_meters,
                eta_minutes: offer.eta_minutes,
                expires_at: offer.expires_at,
                offer_timeout_seconds: OFFER_TIMEOUT_SECONDS,
              },
            };
          } else {
            extra = { dispatch: { matched: false, reason: "NO_DRIVER" } };
          }
        } else {
          extra = { dispatch: { matched: false, reason: "SCHEDULED" } };
        }
      }
      if (!updated) {
        // Baris berubah di bawah kunci (seharusnya tidak terjadi):
        // jawab konflik, jangan pura-pura berhasil.
        return {
          error: fail(
            serverErr(lang, "srv.merchant.order_transition_invalid", {
              status: order.merchant_status ?? "-",
            }),
            409,
            "INVALID_TRANSITION",
          ),
        };
      }
      publish = {
        status: updated.status,
        merchant_status: updated.merchant_status,
        version: updated.version ?? null,
      };
      return {
        data: {
          order: serializeMerchantOrder(updated, { now, accessRole: access.access_role }),
          ...extra,
        },
      };
    });
    if (publish) {
      await publishOrderEvent({
        orderId: id,
        event: "order:status",
        payload: publish,
      }).catch(() => {});
    }
    if (result.error) return result.error;
    if (offered) {
      await notifyNewOffer({
        driverId: offered.driverId,
        order: offered.order,
        attempt: offered.attempt,
      }).catch(() => {});
    }
    return ok(result.data);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
