// POST /api/tinulung/orders/[id]/cancel — batalkan order.
// Hanya: customer pemilik, driver yang ditugaskan, atau admin.
// Bila order dibayar Saldo (ada entri ledger pay:<order_id>), refund penuh
// ke dompet pelanggan dengan idempotency key refund:<order_id>.
import { ok, fail, serializeOrder, cancelOrderInTx, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireCustomerOrDriver, getCustomer, getDriver, isAdmin } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import { publishOrderEvent } from "../../../../../lib/tinulung-realtime.js";

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [id],
      );
      const order = rows[0];
      if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
      const allowed =
        await isAdmin(request) ||
        (auth.customer && order.customer_id === auth.customer.id) ||
        (auth.driver && order.driver_id === auth.driver.id);
      if (!allowed) return { error: fail(serverErr(lang, "srv.order.forbidden_cancel"), 403, "FORBIDDEN") };
      const actor = auth.customer
        ? { id: auth.customer.id, role: "CUSTOMER" }
        : auth.driver
          ? { id: auth.driver.id, role: "DRIVER" }
          : { id: "admin", role: "ADMIN" };
      const { order: updated, refunded } = await cancelOrderInTx(client, order, actor);
      return {
        data: {
          order: serializeOrder(updated, { admin: await isAdmin(request) }),
          refunded,
          refund_note: refunded
            ? serverErr(lang, "srv.order.refund_full")
            : order.payment_method === "Saldo"
              ? serverErr(lang, "srv.order.refund_none_recorded")
              : serverErr(lang, "srv.order.refund_none_cash"),
        },
      };
    });
    if (result.error) return result.error;
    // Beri tahu kedua pihak lewat realtime (best-effort).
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
    return ok(result.data);
  } catch (err) {
    if (err.code === "INVALID_TRANSITION" || err.code === "VERSION_CONFLICT") {
      return fail(
        serverErr(
          lang,
          err.code === "VERSION_CONFLICT"
            ? "srv.order.changed_retry"
            : "srv.order.cannot_cancel",
        ),
        409,
        err.code,
      );
    }
    return dbErrorResponse(err, lang);
  }
}
