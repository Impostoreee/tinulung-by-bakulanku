// POST /api/tinulung/wallet/pay — bayar order dari Saldo Bakulanku.
// Dipanggil setelah order COMPLETED. Double-entry, satu transaksi:
//   - debit  CUSTOMER_WALLET:<customer_id>  sebesar total_fare
//   - credit DRIVER_PAYABLE:<driver_id>      95% total (dibulatkan)
//   - credit PLATFORM                        5% (sisa, tanpa selisih Rp1)
// Idempotency: pay:<order_id> — 1 ride = 1 payment; replay mengembalikan
// hasil yang sama tanpa memotong dua kali.
// Respons TIDAK menyertakan bagi hasil driver (disembunyikan dari pelanggan).
import { ok, fail, readJson, ledgerBalance, insertLedger, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../lib/tinulung-db.js";

export async function POST(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const orderId = body.order_id;
  if (!orderId) return fail("order_id wajib diisi.", 400, "INVALID_BODY");
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [orderId],
      );
      const order = rows[0];
      if (!order) return { error: fail("Order tidak ditemukan.", 404, "NOT_FOUND") };
      if (order.customer_id !== auth.customer.id) {
        return { error: fail("Hanya pemilik order yang boleh membayar.", 403, "FORBIDDEN") };
      }
      if (order.status !== "COMPLETED") {
        return {
          error: fail(`Order ${order.status} belum bisa dibayar Saldo (bayar setelah COMPLETED).`, 409, "INVALID_STATUS"),
        };
      }
      if (!order.driver_id) {
        return { error: fail("Order tanpa driver tidak bisa dibayar Saldo.", 409, "NO_DRIVER") };
      }
      const total = Number(order.total_fare) || 0;
      if (total <= 0) return { error: fail("Total fare tidak valid.", 409, "INVALID_FARE") };

      // Idempotency: sudah dibayar -> kembalikan hasil yang sama.
      const existing = await client.query(
        "SELECT * FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
        [`pay:${order.id}`],
      );
      if (existing.rows.length > 0) {
        return { data: { order_id: order.id, total_fare: total, status: "PAID", duplicate: true, currency: "IDR" } };
      }

      const balance = await ledgerBalance(client, `CUSTOMER_WALLET:${order.customer_id}`);
      if (balance < total) {
        return {
          error: fail(
            `Saldo tidak cukup (saldo Rp${balance.toLocaleString("id-ID")}, butuh Rp${total.toLocaleString("id-ID")}).`,
            402,
            "INSUFFICIENT_BALANCE",
          ),
        };
      }
      const driverShare = Math.round(total * 0.95);
      const platformShare = total - driverShare;
      await insertLedger(client, {
        account: `CUSTOMER_WALLET:${order.customer_id}`,
        ref_type: "PAYMENT",
        ref_id: order.id,
        debit: total,
        idempotency_key: `pay:${order.id}`,
        description: `Bayar order ${order.id} dari Saldo`,
      });
      await insertLedger(client, {
        account: `DRIVER_PAYABLE:${order.driver_id}`,
        ref_type: "PAYMENT",
        ref_id: order.id,
        credit: driverShare,
        idempotency_key: `pay:${order.id}:driver`,
        description: `Bagi hasil order ${order.id}`,
      });
      await insertLedger(client, {
        account: "PLATFORM",
        ref_type: "PAYMENT",
        ref_id: order.id,
        credit: platformShare,
        idempotency_key: `pay:${order.id}:platform`,
        description: `Komisi platform order ${order.id}`,
      });
      return {
        data: {
          order_id: order.id,
          total_fare: total,
          status: "PAID",
          duplicate: false,
          currency: "IDR",
          paid_at: new Date().toISOString(),
        },
      };
    });
    if (result.error) return result.error;
    return ok(result.data);
  } catch (err) {
    return dbErrorResponse(err);
  }
}
