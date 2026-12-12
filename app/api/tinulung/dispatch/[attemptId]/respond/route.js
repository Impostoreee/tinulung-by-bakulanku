// POST /api/tinulung/dispatch/[attemptId]/respond — driver terima/tolak tawaran.
// Body: { action: "ACCEPT" | "REJECT" } (juga menerima "ACCEPTED"/"REJECTED").
// - ACCEPT: order SEARCHING -> ASSIGNED + driver_id, optimistic lock via
//   status (double-accept ditolak 409). Tawaran OFFERED lain untuk order yang
//   sama ditandai TIMEOUT. Gerbang saldo (Andrea 11 Des 2026, semua
//   metode bayar): saldo efektif dompet (dompet - reserve payout
//   REQUESTED, klaster D) + bonus harus >= total potongan ke Tinulung
//   order itu, selain itu 402 INSUFFICIENT_DRIVER_BALANCE dengan
//   { required, shortfall, wallet, bonus, payout_reserve,
//   effective_wallet } dan tawaran TETAP OFFERED
//   (driver bisa top up lalu menerima selama belum kedaluwarsa).
// - REJECT / tawaran kedaluwarsa: tawaran ditandai REJECTED/TIMEOUT lalu
//   otomatis tawarkan kandidat berikut; kandidat habis -> order TETAP SEARCHING.
import {
  ok,
  fail,
  serializeOrder,
  writeStateLog,
  dbErrorResponse,
  driverBalanceSnapshot,
  lockDriverBalance,
  orderAppFee,
} from "../../../../../lib/tinulung-helpers.js";
import { getCommissionPercent, resolveServiceKey } from "../../../../../lib/tinulung-fare.js";
import {
  commissionDueForOrder,
  driverBalanceGate,
} from "../../../../../lib/tinulung-driver-balance.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../../lib/tinulung-realtime.js";
import { offerNextCandidate, expireStaleAttempts } from "../../../../../lib/tinulung-dispatch.js";
import { notifyNewOffer } from "../../../../../lib/tinulung-push.js";

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const { attemptId } = await context.params;
  const body = await request.json().catch(() => ({}));
  const action = String(body.action ?? "").trim().toUpperCase();
  if (!["ACCEPT", "ACCEPTED", "REJECT", "REJECTED"].includes(action)) {
    return fail(serverErr(lang, "srv.dispatch.action_invalid"), 400, "INVALID_ACTION");
  }
  const accept = action.startsWith("ACCEPT");
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_dispatch_attempts WHERE id = $1 FOR UPDATE",
        [attemptId],
      );
      const attempt = rows[0];
      if (!attempt) return { error: fail(serverErr(lang, "srv.dispatch.offer_not_found"), 404, "NOT_FOUND") };
      if (attempt.driver_id !== auth.driver.id) {
        return { error: fail(serverErr(lang, "srv.dispatch.offer_not_yours"), 403, "FORBIDDEN") };
      }
      if (attempt.status !== "OFFERED") {
        return {
          error: fail(serverErr(lang, "srv.dispatch.offer_closed", { status: attempt.status }), 409, "ATTEMPT_CLOSED"),
        };
      }
      const orderRes = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [attempt.order_id],
      );
      const order = orderRes.rows[0];
      if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };

      const expired = new Date(attempt.expires_at).getTime() < Date.now();
      if (expired) {
        await client.query(
          "UPDATE tinulung_dispatch_attempts SET status='TIMEOUT', responded_at=now() WHERE id=$1",
          [attempt.id],
        );
        if (order.status !== "SEARCHING") {
          return { data: { result: "TIMEOUT", order: serializeOrder(order), matched: false } };
        }
        const next = await offerNextCandidate(client, order);
        return { data: { result: "TIMEOUT", matched: Boolean(next), next_offer: next ?? null, order: serializeOrder(order) } };
      }

      if (accept) {
        if (order.status !== "SEARCHING") {
          return {
            error: fail(serverErr(lang, "srv.dispatch.order_taken_status", { status: order.status }), 409, "ORDER_TAKEN"),
          };
        }
        // Gerbang saldo driver: kunci saldo driver ini supaya dua
        // accept bersamaan tidak sama-sama lolos dengan saldo yang
        // sama, lalu bandingkan dompet+bonus dengan potongan order.
        await lockDriverBalance(client, auth.driver.id);
        const balances = await driverBalanceSnapshot(client, auth.driver.id);
        const due = commissionDueForOrder(order, {
          commissionPct: await getCommissionPercent(
            resolveServiceKey(order.service_type, order.variant),
          ),
          appFee: orderAppFee(order),
        });
        const gate = driverBalanceGate({
          wallet: balances.wallet,
          bonus: balances.bonus,
          payoutReserve: balances.payout_reserve,
          required: due.amount,
        });
        if (!gate.can_accept) {
          return {
            error: fail(
              serverErr(lang, "srv.driver.insufficient_balance"),
              402,
              "INSUFFICIENT_DRIVER_BALANCE",
              {
                required: gate.required,
                shortfall: gate.shortfall,
                wallet: gate.wallet,
                bonus: gate.bonus,
                payout_reserve: gate.payout_reserve,
                effective_wallet: gate.effective_wallet,
              },
            ),
          };
        }
        const updated = await client.query(
          `UPDATE tinulung_orders
              SET status='ASSIGNED', driver_id=$1, version=version+1, updated_at=now()
            WHERE id=$2 AND status='SEARCHING'
            RETURNING *`,
          [auth.driver.id, order.id],
        );
        if (updated.rows.length === 0) {
          return { error: fail(serverErr(lang, "srv.dispatch.order_taken"), 409, "ORDER_TAKEN") };
        }
        await client.query(
          "UPDATE tinulung_dispatch_attempts SET status='ACCEPTED', responded_at=now() WHERE id=$1",
          [attempt.id],
        );
        await client.query(
          `UPDATE tinulung_dispatch_attempts SET status='TIMEOUT', responded_at=now()
            WHERE order_id=$1 AND status='OFFERED' AND id <> $2`,
          [order.id, attempt.id],
        );
        await writeStateLog(client, {
          order_id: order.id,
          from_status: "SEARCHING",
          to_status: "ASSIGNED",
          actor_id: auth.driver.id,
          actor_role: "DRIVER",
          note: "Driver menerima tawaran.",
        });
        return { data: { result: "ACCEPTED", order: serializeOrder(updated.rows[0]) } };
      }

      // REJECT -> tawarkan kandidat berikut.
      await client.query(
        "UPDATE tinulung_dispatch_attempts SET status='REJECTED', responded_at=now() WHERE id=$1",
        [attempt.id],
      );
      if (order.status !== "SEARCHING") {
        return { data: { result: "REJECTED", matched: false, order: serializeOrder(order) } };
      }
      const next = await offerNextCandidate(client, order);
      return {
        data: {
          result: "REJECTED",
          matched: Boolean(next),
          next_offer: next ?? null,
          order: serializeOrder(order),
          message: next ? undefined : serverErr(lang, "srv.dispatch.no_more_candidates"),
        },
      };
    });
    if (result.error) return result.error;
    // Driver menerima tawaran (SEARCHING -> ASSIGNED): beri tahu
    // pelanggan lewat realtime (best-effort).
    const acceptedOrder = result.data?.result === "ACCEPTED" ? result.data?.order : null;
    if (acceptedOrder) {
      await publishOrderEvent({
        orderId: acceptedOrder.id,
        event: "order:status",
        payload: {
          status: acceptedOrder.status,
          version: acceptedOrder.version ?? null,
          updated_at: acceptedOrder.updated_at ?? null,
        },
      });
    }
    // Tawaran diteruskan ke kandidat berikut (REJECT / TIMEOUT):
    // kirim notifikasi push ke driver berikutnya (best-effort).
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
