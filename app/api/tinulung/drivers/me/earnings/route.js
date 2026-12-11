// GET /api/tinulung/drivers/me/earnings — pendapatan driver dari LEDGER.
// Auth: sesi DRIVER (driver_id dari sesi — anti-IDOR: driver hanya
// melihat akun DRIVER_PAYABLE miliknya sendiri).
//
// Sumber kebenaran = tinulung_ledger_entries, BUKAN kolom saldo:
//   - total_earned: SUM(credit) ref_type PAYMENT (bagi hasil 95% per
//     trip yang sudah dibayar Saldo; refund mengurangi lewat debit).
//   - balance_payable: SUM(credit - debit) akun DRIVER_PAYABLE — hak
//     driver yang tercatat dan belum ditarik. Penarikan kini tersedia
//     lewat POST /drivers/me/payouts (min Rp50.000, satu permintaan
//     aktif); payout_available di bawah memberi tahu apakah saldo
//     saat ini memenuhi syarat nominal (dan tidak ada permintaan
//     REQUESTED aktif).
//   - earned_today / earned_this_month: batas hari/bulan WIB
//     (Asia/Jakarta), bukan UTC.
//   - trips: jumlah order berbeda yang menghasilkan credit PAYMENT.
// Respons TIDAK PERNAH berisi total_fare order atau bagian platform
// (95/5) — hanya hak driver sendiri. Endpoint ini HANYA untuk driver;
// penumpang tidak punya akses (route pelanggan tidak memanggilnya).
import { ok, pagination, pageMeta, serializeLedgerEntry, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  const account = `DRIVER_PAYABLE:${driverId}`;
  const params = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(params);
  try {
    const [summary, recent, totalRes] = await Promise.all([
      query(
        `SELECT
           COALESCE(SUM(credit - debit), 0)::bigint AS balance_payable,
           COALESCE(SUM(credit) FILTER (WHERE ref_type = 'PAYMENT'), 0)::bigint AS total_earned,
           COALESCE(SUM(debit) FILTER (WHERE ref_type = 'REFUND'), 0)::bigint AS refunded,
           COALESCE(SUM(credit) FILTER (WHERE ref_type = 'PAYMENT' AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'), 0)::bigint AS earned_today,
           COALESCE(SUM(credit) FILTER (WHERE ref_type = 'PAYMENT' AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'), 0)::bigint AS earned_this_month,
           COUNT(DISTINCT ref_id) FILTER (WHERE ref_type = 'PAYMENT' AND credit > 0) AS trips_paid,
           COUNT(DISTINCT ref_id) FILTER (WHERE ref_type = 'PAYMENT' AND credit > 0 AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta') AS trips_today
           FROM tinulung_ledger_entries WHERE account = $1`,
        [account],
      ),
      query(
        `SELECT * FROM tinulung_ledger_entries
          WHERE account = $1
          ORDER BY created_at DESC
          LIMIT $2 OFFSET $3`,
        [account, limit, offset],
      ),
      query(
        "SELECT COUNT(*)::int AS total FROM tinulung_ledger_entries WHERE account = $1",
        [account],
      ),
    ]);
    const s = summary.rows[0] ?? {};
    const balancePayable = Number(s.balance_payable ?? 0);
    // Penarikan tersedia bila saldo >= Rp50.000 dan tidak ada
    // permintaan REQUESTED yang masih aktif.
    const activePayout = await query(
      `SELECT id FROM tinulung_driver_payouts
        WHERE driver_id = $1 AND status = 'REQUESTED' LIMIT 1`,
      [driverId],
    );
    return ok({
      driver_id: driverId,
      currency: "IDR",
      balance_payable: balancePayable,
      total_earned: Number(s.total_earned ?? 0),
      refunded: Number(s.refunded ?? 0),
      earned_today: Number(s.earned_today ?? 0),
      earned_this_month: Number(s.earned_this_month ?? 0),
      trips_paid: Number(s.trips_paid ?? 0),
      trips_today: Number(s.trips_today ?? 0),
      payout_available:
        balancePayable >= 50000 && activePayout.rows.length === 0,
      payout_note: serverErr(lang, "srv.driver.payout_note"),
      entries: recent.rows.map(serializeLedgerEntry),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
