// POST /api/tinulung/dispatch/[attemptId]/respond — driver terima/tolak tawaran.
// Body: { action: "ACCEPT" | "REJECT" } (juga menerima "ACCEPTED"/"REJECTED").
// - ACCEPT: order SEARCHING -> ASSIGNED + driver_id, optimistic lock via
//   status (double-accept ditolak 409). Tawaran OFFERED lain untuk order yang
//   sama ditandai TIMEOUT.
// - REJECT / tawaran kedaluwarsa: tawaran ditandai REJECTED/TIMEOUT lalu
//   otomatis tawarkan kandidat berikut; kandidat habis -> order TETAP SEARCHING.
import { ok, fail, serializeOrder, writeStateLog, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../../lib/tinulung-realtime.js";
import { offerNextCandidate, expireStaleAttempts } from "../../../../../lib/tinulung-dispatch.js";

export async function POST(request, context) {
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const { attemptId } = await context.params;
  const body = await request.json().catch(() => ({}));
  const action = String(body.action ?? "").trim().toUpperCase();
  if (!["ACCEPT", "ACCEPTED", "REJECT", "REJECTED"].includes(action)) {
    return fail('action harus "ACCEPT" atau "REJECT".', 400, "INVALID_ACTION");
  }
  const accept = action.startsWith("ACCEPT");
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_dispatch_attempts WHERE id = $1 FOR UPDATE",
        [attemptId],
      );
      const attempt = rows[0];
      if (!attempt) return { error: fail("Tawaran tidak ditemukan.", 404, "NOT_FOUND") };
      if (attempt.driver_id !== auth.driver.id) {
        return { error: fail("Tawaran ini bukan untuk Anda.", 403, "FORBIDDEN") };
      }
      if (attempt.status !== "OFFERED") {
        return {
          error: fail(`Tawaran sudah ${attempt.status}.`, 409, "ATTEMPT_CLOSED"),
        };
      }
      const orderRes = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [attempt.order_id],
      );
      const order = orderRes.rows[0];
      if (!order) return { error: fail("Order tidak ditemukan.", 404, "NOT_FOUND") };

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
            error: fail(`Order sudah ${order.status} (diambil driver lain).`, 409, "ORDER_TAKEN"),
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
          return { error: fail("Order sudah diambil driver lain.", 409, "ORDER_TAKEN") };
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
          message: next ? undefined : "Tidak ada kandidat lain. Order tetap SEARCHING.",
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
    return ok(result.data);
  } catch (err) {
    return dbErrorResponse(err);
  }
}
