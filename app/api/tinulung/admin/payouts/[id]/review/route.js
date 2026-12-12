// POST /api/tinulung/admin/payouts/[id]/review — admin only.
// Body { action: "PAID"|"REJECTED", note? }.
//   PAID = transfer bank SUDAH dilakukan admin secara manual di luar
//     aplikasi; di sini admin hanya menandai dibayar: dalam satu
//     transaksi berkunci saldo driver, pastikan status masih
//     REQUESTED, lalu debit dompet (DRIVER_PAYABLE saja — saldo bonus
//     tidak pernah didebit untuk penarikan, Andrea 11 Des 2026;
//     ref_type PAYOUT, idempotency `payout:<id>`) dan update status
//     PAID + reviewed_at. Debit diambil DARI RESERVE permintaan ini
//     (klaster D): jumlahnya sudah tertahan sejak REQUESTED dan tidak
//     bisa dipakai gerbang accept/tarik lain, jadi PAID tidak
//     memeriksa dompet mentah >= amount lagi — dompet dan reserve
//     berkurang sama besar, saldo efektif tidak berubah dan PAID
//     tidak membuat minus baru. (Dompet mentah bisa saja di bawah
//     amount bila potongan Tunai selesai melebihi saldo efektif;
//     minus itu sudah tercatat sebagai utang potongan, bukan akibat
//     PAID, dan reserve tetap wajib dibayar.)
//   REJECTED = update status + admin_note di bawah kunci saldo yang
//     sama (reserve terlepas), tanpa perubahan ledger.
//     Alasan penolakan wajib (min. 3 karakter) supaya driver tahu
//     kenapa ditolak.
import {
  ok,
  fail,
  insertLedger,
  lockDriverBalance,
  driverBalanceSnapshot,
  dbErrorResponse,
} from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../../lib/tinulung-db.js";
import { serializePayoutAdmin } from "../../route.js";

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
      serverErr(lang, "srv.admin.payout_action_invalid"),
      400,
      "INVALID_ACTION",
    );
  }
  if (action === "REJECTED" && note.length < 3) {
    return fail(
      serverErr(lang, "srv.admin.payout_reject_reason"),
      400,
      "REASON_REQUIRED",
    );
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_driver_payouts WHERE id = $1 FOR UPDATE",
        [payoutId],
      );
      const payout = rows[0];
      if (!payout) {
        const e = new Error("PAYOUT_NOT_FOUND");
        e.code = "PAYOUT_NOT_FOUND";
        throw e;
      }
      if (payout.status !== "REQUESTED") {
        const e = new Error("PAYOUT_NOT_REQUESTED");
        e.code = "PAYOUT_NOT_REQUESTED";
        throw e;
      }
      if (action === "PAID") {
        await lockDriverBalance(client, payout.driver_id);
        const account = `DRIVER_PAYABLE:${payout.driver_id}`;
        const entry = await insertLedger(client, {
          account,
          ref_type: "PAYOUT",
          ref_id: payout.id,
          debit: Number(payout.amount),
          idempotency_key: `payout:${payout.id}`,
          description: `Penarikan saldo driver ${payout.id}`,
        });
        if (!entry) {
          const e = new Error("PAYOUT_DUPLICATE");
          e.code = "PAYOUT_DUPLICATE";
          throw e;
        }
        const updated = await client.query(
          `UPDATE tinulung_driver_payouts
              SET status = 'PAID', admin_note = $2, reviewed_at = now()
            WHERE id = $1 RETURNING *`,
          [payout.id, note || null],
        );
        const snap = await driverBalanceSnapshot(client, payout.driver_id);
        return { payout: updated.rows[0], balance: snap.wallet, snap };
      }
      await lockDriverBalance(client, payout.driver_id);
      const updated = await client.query(
        `UPDATE tinulung_driver_payouts
            SET status = 'REJECTED', admin_note = $2, reviewed_at = now()
          WHERE id = $1 RETURNING *`,
        [payout.id, note],
      );
      const snap = await driverBalanceSnapshot(client, payout.driver_id);
      return { payout: updated.rows[0], balance: snap.wallet, snap };
    });
    const full = await query(
      `SELECT p.*, d.name AS driver_name, d.phone AS driver_phone,
              d.vehicle_brand AS driver_vehicle_brand,
              d.vehicle_plate AS driver_vehicle_plate
         FROM tinulung_driver_payouts p
         JOIN tinulung_drivers d ON d.id = p.driver_id
        WHERE p.id = $1`,
      [payoutId],
    );
    return ok({
      payout: serializePayoutAdmin(full.rows[0]),
      balance: result.balance,
      wallet: result.snap?.wallet ?? null,
      bonus: result.snap?.bonus ?? null,
      payout_reserve: result.snap?.payout_reserve ?? null,
      effective_wallet: result.snap?.effective_wallet ?? null,
      withdrawable: result.snap?.withdrawable ?? null,
    });
  } catch (err) {
    if (err.code === "PAYOUT_NOT_FOUND") {
      return fail(
        serverErr(lang, "srv.admin.payout_not_found"),
        404,
        "PAYOUT_NOT_FOUND",
      );
    }
    if (err.code === "PAYOUT_NOT_REQUESTED") {
      return fail(
        serverErr(lang, "srv.admin.payout_not_requested"),
        409,
        "PAYOUT_NOT_REQUESTED",
      );
    }
    if (err.code === "PAYOUT_DUPLICATE") {
      return fail(
        serverErr(lang, "srv.admin.payout_duplicate"),
        409,
        "PAYOUT_DUPLICATE",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
