// POST /api/tinulung/admin/customer-payouts/[id]/review — admin only.
// Body { action: "PAID"|"REJECTED", note? }.
//   PAID = transfer bank SUDAH dilakukan admin secara manual di luar
//     aplikasi; di sini admin hanya menandai dibayar: dalam satu
//     transaksi, pastikan status masih PENDING + saldo pelanggan >=
//     amount, lalu debit ledger CUSTOMER_WALLET (ref_type PAYOUT,
//     idempotency `customer-payout:<id>` — tandai dibayar dua kali
//     TIDAK memotong dua kali) dan update status PAID + processed_at.
//     Bila saldo ternyata kurang, tolak 409 INSUFFICIENT dan status
//     TIDAK diubah (transaksi rollback).
//   REJECTED = update status + admin_note, tanpa perubahan ledger.
//     Alasan penolakan wajib (min. 3 karakter) supaya pelanggan tahu
//     kenapa ditolak (meniru pola penarikan driver).
import {
  ok,
  fail,
  insertLedger,
  ledgerBalance,
  lockCustomerWallet,
  dbErrorResponse,
} from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../../lib/tinulung-db.js";
import {
  CUSTOMER_PAYOUT_ADMIN_COLUMNS,
  serializeCustomerPayoutAdmin,
} from "../../../../../../lib/tinulung-customer-payouts.js";

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const payoutId = params?.id;
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const action =
    typeof body?.action === "string" ? body.action.toUpperCase() : "";
  const note =
    typeof body?.note === "string" ? body.note.trim().slice(0, 500) : "";
  if (!["PAID", "REJECTED"].includes(action)) {
    return fail(
      serverErr(lang, "srv.admin.customer_payout_action_invalid"),
      400,
      "INVALID_ACTION",
    );
  }
  if (action === "REJECTED" && note.length < 3) {
    return fail(
      serverErr(lang, "srv.admin.customer_payout_reject_reason"),
      400,
      "REASON_REQUIRED",
    );
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_customer_payouts WHERE id = $1 FOR UPDATE",
        [payoutId],
      );
      const payout = rows[0];
      if (!payout) {
        const e = new Error("CUSTOMER_PAYOUT_NOT_FOUND");
        e.code = "CUSTOMER_PAYOUT_NOT_FOUND";
        throw e;
      }
      if (payout.status !== "PENDING") {
        const e = new Error("CUSTOMER_PAYOUT_NOT_PENDING");
        e.code = "CUSTOMER_PAYOUT_NOT_PENDING";
        throw e;
      }
      if (action === "PAID") {
        const account = `CUSTOMER_WALLET:${payout.customer_id}`;
        // Kunci Saldo pelanggan sebelum cek (audit 6): tanpa ini
        // PAID balapan dengan debit order/tip pelanggan yang sama —
        // keduanya lolos cek saldo lama dan saldo bisa minus.
        // Sesudah kunci baris payout, sebelum cek; saldo kurang
        // tetap 409 INSUFFICIENT jujur, status tidak berubah.
        await lockCustomerWallet(client, payout.customer_id);
        const balance = await ledgerBalance(client, account);
        if (balance < Number(payout.amount)) {
          const e = new Error("CUSTOMER_PAYOUT_INSUFFICIENT");
          e.code = "CUSTOMER_PAYOUT_INSUFFICIENT";
          throw e;
        }
        const entry = await insertLedger(client, {
          account,
          ref_type: "PAYOUT",
          ref_id: payout.id,
          debit: Number(payout.amount),
          idempotency_key: `customer-payout:${payout.id}`,
          description: `Penarikan saldo pelanggan ${payout.id}`,
        });
        if (!entry) {
          const e = new Error("CUSTOMER_PAYOUT_DUPLICATE");
          e.code = "CUSTOMER_PAYOUT_DUPLICATE";
          throw e;
        }
        const updated = await client.query(
          `UPDATE tinulung_customer_payouts
              SET status = 'PAID', admin_note = $2, processed_at = now()
            WHERE id = $1 RETURNING *`,
          [payout.id, note || null],
        );
        const newBalance = await ledgerBalance(client, account);
        return { payout: updated.rows[0], balance: newBalance };
      }
      const updated = await client.query(
        `UPDATE tinulung_customer_payouts
            SET status = 'REJECTED', admin_note = $2, processed_at = now()
          WHERE id = $1 RETURNING *`,
        [payout.id, note],
      );
      return { payout: updated.rows[0], balance: null };
    });
    const full = await query(
      `SELECT ${CUSTOMER_PAYOUT_ADMIN_COLUMNS} WHERE p.id = $1`,
      [payoutId],
    );
    return ok({
      payout: serializeCustomerPayoutAdmin(full.rows[0]),
      balance: result.balance,
    });
  } catch (err) {
    if (err.code === "CUSTOMER_PAYOUT_NOT_FOUND") {
      return fail(
        serverErr(lang, "srv.admin.customer_payout_not_found"),
        404,
        "PAYOUT_NOT_FOUND",
      );
    }
    if (err.code === "CUSTOMER_PAYOUT_NOT_PENDING") {
      return fail(
        serverErr(lang, "srv.admin.customer_payout_not_pending"),
        409,
        "PAYOUT_NOT_PENDING",
      );
    }
    if (err.code === "CUSTOMER_PAYOUT_INSUFFICIENT") {
      return fail(
        serverErr(lang, "srv.admin.customer_payout_insufficient"),
        409,
        "INSUFFICIENT",
      );
    }
    if (err.code === "CUSTOMER_PAYOUT_DUPLICATE") {
      return fail(
        serverErr(lang, "srv.admin.customer_payout_duplicate"),
        409,
        "PAYOUT_DUPLICATE",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
