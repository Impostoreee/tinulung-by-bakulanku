// POST /api/tinulung/drivers/me/payouts/[id]/cancel — driver
// membatalkan permintaan penarikannya SENDIRI yang masih REQUESTED
// (paket bug sedang T Driver poin 4, 12 Des 2026).
// Auth: sesi DRIVER (driver_id dari sesi — anti-IDOR: baris milik
// driver lain menjawab 404 sama seperti tidak ada).
//
// Perilaku:
//   - REQUESTED milik sendiri -> status CANCELLED + cancelled_at
//     (migrasi 050). Reserve adalah turunan baris REQUESTED
//     (migrasi 047), jadi reserve lepas seketika saat commit dan
//     saldo efektif kembali utuh — tanpa entri ledger (saldo
//     memang belum dipotong saat REQUESTED). Respons menyertakan
//     snapshot saldo sesudah batal.
//   - Sudah CANCELLED -> 200 replayed: true (idempoten; klik
//     ganda/retry jaringan tidak error dan tidak mengubah apa pun).
//   - PAID/REJECTED -> 409 NOT_CANCELLABLE (keputusan admin sudah
//     final; PAID sudah mendebit ledger).
//   - Tidak ada / bukan milik sendiri -> 404 PAYOUT_NOT_FOUND.
//
// Atomik: satu UPDATE ... WHERE id AND driver_id AND status =
// 'REQUESTED' — balapan dengan review admin (PAID/REJECTED) hanya
// dimenangkan satu pihak; yang kalah membaca status akhir dan
// menjawab sesuai itu. Sengaja TANPA kunci advisory saldo:
// pembatalan tidak menulis ledger dan reserve turunannya, jadi
// tidak ada invariant saldo yang perlu dikunci; snapshot dibaca
// sesudah update ter-commit supaya reserve yang dilaporkan sudah
// terlepas. Permintaan baru sesudah batal tetap lewat POST payouts
// berkunci saldo + unique index satu REQUESTED (047).
import {
  ok,
  fail,
  driverBalanceSnapshot,
  dbErrorResponse,
} from "../../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../../lib/tinulung-db.js";
import { payoutCancelDecision } from "../../../../../../../lib/tinulung-driver-payout-account.js";

function serializePayout(row) {
  if (!row) return null;
  return {
    id: row.id,
    driver_id: row.driver_id,
    amount: Number(row.amount) || 0,
    bank_name: row.bank_name ?? null,
    account_number: row.account_number ?? null,
    account_holder: row.account_holder ?? null,
    status: row.status ?? null,
    admin_note: row.admin_note ?? null,
    requested_at: row.requested_at ?? null,
    reviewed_at: row.reviewed_at ?? null,
    cancelled_at: row.cancelled_at ?? null,
  };
}

export async function POST(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  const payoutId = params?.id;
  try {
    const updated = await query(
      `UPDATE tinulung_driver_payouts
          SET status = 'CANCELLED', cancelled_at = now()
        WHERE id = $1 AND driver_id = $2 AND status = 'REQUESTED'
        RETURNING *`,
      [payoutId, driverId],
    );
    let payout = updated.rows[0] ?? null;
    let replayed = false;
    if (!payout) {
      // Tidak ada baris REQUESTED milik sendiri dengan id itu:
      // bedakan tidak-ada/bukan-milik (404), sudah dibatalkan
      // (replay idempoten), dan sudah diputuskan admin (409)
      // memakai keputusan murni yang sama dengan uji lokal.
      const { rows } = await query(
        "SELECT * FROM tinulung_driver_payouts WHERE id = $1 LIMIT 1",
        [payoutId],
      );
      const decision = payoutCancelDecision({
        payout: rows[0] ?? null,
        driverId,
      });
      if (!decision.ok && decision.code === "NOT_FOUND") {
        return fail(
          serverErr(lang, "srv.driver.payout_not_found"),
          404,
          "PAYOUT_NOT_FOUND",
        );
      }
      if (!decision.ok) {
        return fail(
          serverErr(lang, "srv.driver.payout_not_cancellable"),
          409,
          "NOT_CANCELLABLE",
          { status: decision.status },
        );
      }
      // ALREADY_CANCELLED (atau REQUESTED yang baru saja berubah
      // di antara UPDATE dan SELECT ini — perlakukan sebagai
      // replay; status akhir di baris yang dikembalikan jujur).
      payout = rows[0];
      replayed = true;
    }
    const snap = await driverBalanceSnapshot(query, driverId);
    return ok({
      payout: serializePayout(payout),
      replayed,
      balance_payable: snap.wallet,
      wallet: snap.wallet,
      bonus: snap.bonus,
      payout_reserve: snap.payout_reserve,
      effective_wallet: snap.effective_wallet,
      withdrawable: snap.withdrawable,
      has_active_request: snap.active_payout_count > 0,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
