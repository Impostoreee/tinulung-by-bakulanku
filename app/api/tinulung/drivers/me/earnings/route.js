// GET /api/tinulung/drivers/me/earnings — pendapatan driver dari LEDGER.
// Auth: sesi DRIVER (driver_id dari sesi — anti-IDOR: driver hanya
// melihat akun DRIVER_PAYABLE miliknya sendiri).
//
// Sumber kebenaran = tinulung_ledger_entries, BUKAN kolom saldo:
//   - total_earned: SUM(credit) ref_type PAYMENT (bagi hasil 95% per
//     trip yang sudah dibayar Saldo; refund mengurangi lewat debit).
//   - balance_payable: SUM(credit - debit) akun DRIVER_PAYABLE — hak
//     driver yang tercatat dan belum ditarik. Penarikan tersedia
//     lewat POST /drivers/me/payouts (min Rp25.000 — keputusan Andrea,
//     PAYOUT_MIN di payouts route; satu permintaan aktif);
//     payout_available di bawah memberi tahu apakah saldo saat ini
//     memenuhi syarat nominal (dan tidak ada permintaan REQUESTED
//     aktif).
//   - earned_today / earned_this_month: batas hari/bulan WIB
//     (Asia/Jakarta), bukan UTC.
//   - trips: jumlah order berbeda yang menghasilkan credit PAYMENT.
// Respons TIDAK PERNAH berisi total_fare order atau bagian platform
// (95/5) — hanya hak driver sendiri. Endpoint ini HANYA untuk driver;
// penumpang tidak punya akses (route pelanggan tidak memanggilnya).
//
// PERLUASAN Paket D (11 Des 2026), semua field lama dipertahankan:
//   - series { day[7], week[4], month[6] }: batang grafik dari kredit
//     PAYMENT yang sama, zona WIB (hari terakhir / minggu kalender
//     Senin–Minggu / bulan kalender; batang kosong = 0). Tiap batang
//     { label, total, period_start }.
//   - recent_orders: maks 20 order COMPLETED terakhir driver ini
//     dengan bagian driver dari ledger (SUM kredit PAYMENT per ref
//     order; order Tunai tanpa kredit Saldo = 0 apa adanya).
//     completed_at dari tinulung_order_state_logs (fallback updated_at).
//     pickup_address/destination_address ikut (Paket B) untuk judul
//     rute di tab Pendapatan — order milik driver ini sendiri.
//   - stats { completed_count, cancelled_count, completion_pct,
//     cancellation_pct }: persen dari order yang sudah berakhir;
//     null bila belum ada order selesai+batal (tidak dikarang).
//   - rating_avg / rating_count dari tinulung_drivers (rating_avg
//     null bila belum ada rating).
//   - payout_min: ambang penarikan yang berlaku (Rp25.000).
// PERLUASAN saldo dua kantong (Andrea 11 Des 2026), field lama utuh:
//   - wallet = balance_payable (dompet: top up + penghasilan).
//   - bonus: saldo DRIVER_BONUS (promo; tidak bisa ditarik, hanya
//     potongan order Tunai).
//   - withdrawable = wallet (bonus tidak pernah ikut ditarik).
//   - promo { received, amount }: bonus 50 driver pertama.
//   - bonus_entries: mutasi kantong bonus terbaru (maks 20).
//   - account_balance: saldo CUSTOMER_WALLET akun yang sama
//     (sumber top up Saldo; baca saja, untuk kartu sumber di
//     panel Top up pratinjau — sesi DRIVER tidak bisa GET /wallet
//     yang khusus CUSTOMER).
// payout_available kini berarti withdrawable >= Rp25.000 (sama
// angkanya dengan sebelumnya karena withdrawable = dompet).
// Jam online TIDAK disertakan: durasi online tidak tercatat di mana
// pun (tinulung_drivers hanya is_online + last_location_at /
// last_idle_at, tanpa online_since / tabel sesi online) — mengarang
// angka jam online dari data itu tidak jujur.
import { ok, pagination, pageMeta, serializeLedgerEntry, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import {
  buildEarningsSeries,
  completionStats,
} from "../../../../../lib/tinulung-earnings-series.js";
import { ORDER_COMPLETED_AT_SQL } from "../../../../../lib/tinulung-chat-retention.js";
import {
  driverBonusAccount,
  driverPromoKey,
} from "../../../../../lib/tinulung-driver-balance.js";

// Ambang minimum penarikan — sama dengan PAYOUT_MIN di
// POST /drivers/me/payouts (keputusan Andrea: Rp25.000).
const PAYOUT_MIN = 25000;

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  const account = `DRIVER_PAYABLE:${driverId}`;
  const params = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(params);
  try {
    const [summary, recent, totalRes, daily, recentOrders, orderStats, driverRow] =
      await Promise.all([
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
        // Total kredit PAYMENT per hari WIB, cukup jauh ke belakang
        // untuk batang bulan tertua (6 bulan) dan minggu tertua
        // (4 minggu) — agregasi batangnya murni di
        // tinulung-earnings-series.js.
        query(
          `SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date::text AS day,
                  COALESCE(SUM(credit), 0)::bigint AS total
             FROM tinulung_ledger_entries
            WHERE account = $1 AND ref_type = 'PAYMENT' AND credit > 0
              AND created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta')
                                   - interval '5 months') AT TIME ZONE 'Asia/Jakarta'
            GROUP BY day
            ORDER BY day`,
          [account],
        ),
        query(
          `SELECT o.id AS order_id, o.service_type, o.variant,
                  o.pickup_address, o.destination_address,
                  ${ORDER_COMPLETED_AT_SQL} AS completed_at,
                  COALESCE((
                    SELECT SUM(le.credit) FROM tinulung_ledger_entries le
                     WHERE le.account = $2 AND le.ref_type = 'PAYMENT'
                       AND le.ref_id = o.id::text
                  ), 0)::bigint AS driver_share
             FROM tinulung_orders o
            WHERE o.driver_id = $1 AND o.status = 'COMPLETED'
            ORDER BY completed_at DESC, o.id DESC
            LIMIT 20`,
          [driverId, account],
        ),
        query(
          `SELECT
             COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed_count,
             COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_count
             FROM tinulung_orders WHERE driver_id = $1`,
          [driverId],
        ),
        query(
          "SELECT rating_avg, rating_count FROM tinulung_drivers WHERE id = $1 LIMIT 1",
          [driverId],
        ),
      ]);
    const s = summary.rows[0] ?? {};
    const balancePayable = Number(s.balance_payable ?? 0);
    // Penarikan tersedia bila saldo >= Rp25.000 dan tidak ada
    // permintaan REQUESTED yang masih aktif.
    const activePayout = await query(
      `SELECT id FROM tinulung_driver_payouts
        WHERE driver_id = $1 AND status = 'REQUESTED' LIMIT 1`,
      [driverId],
    );
    const statsRow = orderStats.rows[0] ?? {};
    const ratingRow = driverRow.rows[0] ?? {};
    const userId = auth.driver.user_id ?? auth.user?.id ?? null;
    const [bonusRes, promoRes, bonusEntriesRes, accountRes] = await Promise.all([
      query(
        "SELECT COALESCE(SUM(credit - debit), 0)::bigint AS balance FROM tinulung_ledger_entries WHERE account = $1",
        [driverBonusAccount(driverId)],
      ),
      query(
        "SELECT credit FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
        [driverPromoKey(driverId)],
      ),
      query(
        `SELECT * FROM tinulung_ledger_entries
          WHERE account = $1
          ORDER BY created_at DESC
          LIMIT 20`,
        [driverBonusAccount(driverId)],
      ),
      userId
        ? query(
            "SELECT COALESCE(SUM(credit - debit), 0)::bigint AS balance FROM tinulung_ledger_entries WHERE account = $1",
            [`CUSTOMER_WALLET:${userId}`],
          )
        : Promise.resolve({ rows: [] }),
    ]);
    const bonus = Number(bonusRes.rows[0]?.balance ?? 0);
    const promoReceived = promoRes.rows.length > 0;
    return ok({
      driver_id: driverId,
      currency: "IDR",
      balance_payable: balancePayable,
      wallet: balancePayable,
      bonus,
      withdrawable: balancePayable,
      promo: {
        received: promoReceived,
        amount: promoReceived ? Number(promoRes.rows[0].credit) || 0 : 0,
      },
      bonus_entries: bonusEntriesRes.rows.map(serializeLedgerEntry),
      account_balance: userId
        ? Number(accountRes.rows[0]?.balance ?? 0)
        : null,
      total_earned: Number(s.total_earned ?? 0),
      refunded: Number(s.refunded ?? 0),
      earned_today: Number(s.earned_today ?? 0),
      earned_this_month: Number(s.earned_this_month ?? 0),
      trips_paid: Number(s.trips_paid ?? 0),
      trips_today: Number(s.trips_today ?? 0),
      payout_available:
        balancePayable >= PAYOUT_MIN && activePayout.rows.length === 0,
      payout_min: PAYOUT_MIN,
      payout_note: serverErr(lang, "srv.driver.payout_note"),
      series: buildEarningsSeries(
        daily.rows.map((r) => ({ day: r.day, total: Number(r.total ?? 0) })),
      ),
      recent_orders: recentOrders.rows.map((r) => ({
        order_id: r.order_id,
        service_type: r.service_type ?? null,
        variant: r.variant ?? null,
        pickup_address: r.pickup_address ?? null,
        destination_address: r.destination_address ?? null,
        completed_at:
          r.completed_at instanceof Date
            ? r.completed_at.toISOString()
            : (r.completed_at ?? null),
        driver_share: Number(r.driver_share ?? 0),
      })),
      stats: completionStats(statsRow.completed_count, statsRow.cancelled_count),
      rating_avg:
        ratingRow.rating_avg == null ? null : Number(ratingRow.rating_avg),
      rating_count: Number(ratingRow.rating_count ?? 0),
      entries: recent.rows.map(serializeLedgerEntry),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
