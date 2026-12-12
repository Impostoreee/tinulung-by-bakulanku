// GET /api/tinulung/drivers/me/earnings — pendapatan driver.
// Auth: sesi DRIVER (driver_id dari sesi — anti-IDOR: driver hanya
// melihat akun DRIVER_PAYABLE miliknya sendiri).
//
// Pendapatan jujur (klaster D poin 10, 12 Des 2026) — komponennya
// dibedakan di app/lib/tinulung-driver-earnings.js, settle/ledger
// TIDAK diubah:
//   - Bagi hasil trip Saldo: kredit PAYMENT kunci
//     settle:<order_id>:driver.
//   - Tip: kredit ref_type TIP (Saldo + QRIS) masuk pendapatan.
//   - Bagian driver order Tunai COMPLETED: tidak ada kredit ledger
//     (driver memegang tunai pelanggan), diturunkan dari potongan
//     Tunai tercatat + snapshot order — masuk total seumur/hari/
//     bulan, grafik series, dan driver_share order terakhir (bukan
//     Rp0 lagi). Tanggalnya = completed_at order (WIB).
//   - Penggantian harga barang T-Mart/T-Shop (kredit PAYMENT kunci
//     settle:<order_id>:goods:driver) BUKAN penghasilan — dikeluarkan
//     dari semua total/series/order terakhir.
//   - Top up/koreksi admin/penarikan/potongan Tunai/promo bonus juga
//     bukan penghasilan.
// recent_orders.driver_share = bagian tarif order itu saja (konsisten
// dengan ringkasan selesai trip); tip order yang sama dikirim
// terpisah sebagai recent_orders.tip dan sudah termasuk di total.
//   - balance_payable/wallet: SUM(credit - debit) DRIVER_PAYABLE.
//   - payout_reserve: total REQUESTED tertahan; effective_wallet =
//     withdrawable = wallet - payout_reserve (bonus tidak ikut).
//     payout_available = withdrawable >= Rp25.000 dan tidak ada
//     permintaan aktif.
//   - earned_today / earned_this_month: batas hari/bulan WIB.
//   - trips_paid: order berbeda berbagi hasil (Saldo + Tunai);
//     trips_today sama untuk hari WIB ini. Tip tidak menambah trip.
// Respons TIDAK PERNAH berisi total_fare order atau bagian platform
// — hanya hak driver sendiri. Endpoint ini HANYA untuk driver.
//
// Field lama dipertahankan: series { day[7], week[4], month[6] },
// recent_orders (COMPLETED, completed_at dari state logs fallback
// updated_at), stats, rating_avg/count, payout_min,
// bonus/promo/bonus_entries/account_balance. Jam online TIDAK
// disertakan: tidak tercatat di mana pun — mengarangnya tidak jujur.
//
// PAGINATION RIWAYAT (paket bug sedang poin 7, 12 Des 2026): riwayat
// tidak lagi mentok 20. Tiap daftar menerima offset/limit berawalan
// namanya — ?orders_offset=&orders_limit= (recent_orders),
// ?entries_offset=&entries_limit= (mutasi Saldo; tanpa awalan,
// page/limit lama tetap berlaku untuk entries),
// ?bonus_offset=&bonus_limit= (mutasi Saldo bonus) — bawaan 20,
// maks 100 (offsetLimit). Respons membawa meta jujur per daftar:
// recent_orders_pagination / entries_pagination /
// bonus_entries_pagination { offset, limit, total, returned,
// has_more, next_offset } supaya UI hanya menampilkan tombol Muat
// lagi bila memang masih ada. Urutan stabil: waktu DESC + id DESC.
import { ok, pagination, pageMeta, offsetLimit, offsetPageMeta, serializeLedgerEntry, orderAppFee, driverPayoutReserve, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { getCommissionPercent, resolveServiceKey } from "../../../../../lib/tinulung-fare.js";
import {
  buildEarningsSeries,
  completionStats,
} from "../../../../../lib/tinulung-earnings-series.js";
import { ORDER_COMPLETED_AT_SQL } from "../../../../../lib/tinulung-chat-retention.js";
import {
  driverBonusAccount,
  driverPromoKey,
  effectiveWalletBalance,
} from "../../../../../lib/tinulung-driver-balance.js";
import {
  DRIVER_EARNING_LEDGER_CONDITION,
  cashOrderDriverShare,
  summarizeCashEarnings,
} from "../../../../../lib/tinulung-driver-earnings.js";

// Ambang minimum penarikan — sama dengan PAYOUT_MIN di
// POST /drivers/me/payouts (keputusan Andrea: Rp25.000).
const PAYOUT_MIN = 25000;

// Kolom order yang dibutuhkan turunan bagian driver Tunai + tampilan
// order terakhir. fare_snapshot/merchant_* adalah snapshot saat order
// dibuat, jadi angkanya tidak berubah oleh tarif/komisi sesudahnya.
const ORDER_EARNING_COLUMNS = `
  o.id AS order_id, o.service_type, o.variant, o.payment_method,
  o.total_fare, o.fare_snapshot, o.merchant_id, o.merchant_food_total,
  o.merchant_commission_percent, o.merchant_commission_amount,
  o.merchant_net_amount, o.merchant_discount_amount,
  o.merchant_food_total_before_discount, o.merchant_promo_id`;

// Total potongan Tunai tercatat satu order (bonus+dompet, bisa
// negatif); NULL bila tidak ada catatan (potongan 0 / order lama).
const CASH_COMMISSION_SQL = `(
  SELECT SUM(le.debit - le.credit) FROM tinulung_ledger_entries le
   WHERE le.idempotency_key IN (
     'cash-commission:' || o.id::text || ':bonus',
     'cash-commission:' || o.id::text || ':wallet')
)`;

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  const account = `DRIVER_PAYABLE:${driverId}`;
  const params = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(params);
  // Jendela tiap daftar riwayat (poin 7). entries: awalan entries_
  // didahulukan; tanpa itu page/limit lama yang berlaku (kompat).
  const entriesWindow =
    params.has("entries_offset") || params.has("entries_limit")
      ? offsetLimit(params, { defaultLimit: 20, prefix: "entries" })
      : { offset, limit };
  const ordersWindow = offsetLimit(params, { defaultLimit: 20, prefix: "orders" });
  const bonusWindow = offsetLimit(params, { defaultLimit: 20, prefix: "bonus" });
  try {
    const [summary, recent, totalRes, daily, cashOrders, recentOrders, recentOrdersTotalRes, orderStats, driverRow, payoutReserveInfo] =
      await Promise.all([
        query(
          `SELECT
             COALESCE(SUM(credit - debit), 0)::bigint AS balance_payable,
             COALESCE(SUM(credit) FILTER (WHERE ${DRIVER_EARNING_LEDGER_CONDITION}), 0)::bigint AS ledger_earned,
             COALESCE(SUM(credit) FILTER (WHERE ref_type = 'TIP' AND credit > 0), 0)::bigint AS total_tips,
             COALESCE(SUM(debit) FILTER (WHERE ref_type = 'REFUND'), 0)::bigint AS refunded,
             COALESCE(SUM(credit) FILTER (WHERE ${DRIVER_EARNING_LEDGER_CONDITION} AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'), 0)::bigint AS earned_today,
             COALESCE(SUM(credit) FILTER (WHERE ${DRIVER_EARNING_LEDGER_CONDITION} AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'), 0)::bigint AS earned_this_month,
             COUNT(DISTINCT ref_id) FILTER (WHERE ref_type = 'PAYMENT' AND credit > 0 AND COALESCE(idempotency_key, '') NOT LIKE 'settle:%:goods:driver') AS trips_paid,
             COUNT(DISTINCT ref_id) FILTER (WHERE ref_type = 'PAYMENT' AND credit > 0 AND COALESCE(idempotency_key, '') NOT LIKE 'settle:%:goods:driver' AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta') AS trips_today
             FROM tinulung_ledger_entries WHERE account = $1`,
          [account],
        ),
        query(
          `SELECT * FROM tinulung_ledger_entries
            WHERE account = $1
            ORDER BY created_at DESC, id DESC
            LIMIT $2 OFFSET $3`,
          [account, entriesWindow.limit, entriesWindow.offset],
        ),
        query(
          "SELECT COUNT(*)::int AS total FROM tinulung_ledger_entries WHERE account = $1",
          [account],
        ),
        // Total penghasilan ledger per hari WIB (bagi hasil Saldo +
        // tip, tanpa harga barang), cukup jauh untuk batang bulan
        // tertua; bagian Tunai digabung per hari di bawah.
        query(
          `SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date::text AS day,
                  COALESCE(SUM(credit), 0)::bigint AS total
             FROM tinulung_ledger_entries
            WHERE account = $1 AND ${DRIVER_EARNING_LEDGER_CONDITION}
              AND created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta')
                                   - interval '5 months') AT TIME ZONE 'Asia/Jakarta'
            GROUP BY day
            ORDER BY day`,
          [account],
        ),
        // Semua order Tunai COMPLETED driver ini: bagian drivernya
        // diturunkan di JS dari potongan tercatat + snapshot.
        query(
          `SELECT ${ORDER_EARNING_COLUMNS},
                  ${ORDER_COMPLETED_AT_SQL} AS completed_at,
                  ${CASH_COMMISSION_SQL}::bigint AS cash_commission_amount
             FROM tinulung_orders o
            WHERE o.driver_id = $1 AND o.status = 'COMPLETED'
              AND o.payment_method = 'Tunai'`,
          [driverId],
        ),
        query(
          `SELECT ${ORDER_EARNING_COLUMNS},
                  o.pickup_address, o.destination_address,
                  ${ORDER_COMPLETED_AT_SQL} AS completed_at,
                  COALESCE((
                    SELECT SUM(le.credit) FROM tinulung_ledger_entries le
                     WHERE le.account = $2 AND le.ref_type = 'PAYMENT'
                       AND le.ref_id = o.id::text
                       AND COALESCE(le.idempotency_key, '') NOT LIKE 'settle:%:goods:driver'
                  ), 0)::bigint AS ledger_driver_share,
                  COALESCE((
                    SELECT SUM(le.credit) FROM tinulung_ledger_entries le
                     WHERE le.account = $2 AND le.ref_type = 'TIP'
                       AND le.ref_id = o.id::text AND le.credit > 0
                  ), 0)::bigint AS tip,
                  ${CASH_COMMISSION_SQL}::bigint AS cash_commission_amount
             FROM tinulung_orders o
            WHERE o.driver_id = $1 AND o.status = 'COMPLETED'
            ORDER BY completed_at DESC, o.id DESC
            LIMIT $3 OFFSET $4`,
          [driverId, account, ordersWindow.limit, ordersWindow.offset],
        ),
        query(
          `SELECT COUNT(*)::int AS total FROM tinulung_orders o
            WHERE o.driver_id = $1 AND o.status = 'COMPLETED'`,
          [driverId],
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
        driverPayoutReserve(query, driverId),
      ]);
    const s = summary.rows[0] ?? {};
    const balancePayable = Number(s.balance_payable ?? 0);
    const payoutReserve = payoutReserveInfo.reserve;
    const effectiveWallet = effectiveWalletBalance({
      wallet: balancePayable,
      payoutReserve,
    });

    // Bagian driver tiap order Tunai. Persen komisi hanya dibutuhkan
    // bila potongannya tidak tercatat (potongan 0 / order lama).
    const commissionPctByService = new Map();
    const cashShareByOrderId = new Map();
    const cashEvents = [];
    for (const row of cashOrders.rows) {
      const order = { ...row, id: row.order_id };
      let commissionPct;
      if (row.cash_commission_amount == null) {
        const serviceKey = resolveServiceKey(row.service_type, row.variant);
        if (!commissionPctByService.has(serviceKey)) {
          commissionPctByService.set(
            serviceKey,
            await getCommissionPercent(serviceKey),
          );
        }
        commissionPct = commissionPctByService.get(serviceKey);
      }
      const share = cashOrderDriverShare(order, {
        cashCommissionAmount:
          row.cash_commission_amount == null
            ? null
            : Number(row.cash_commission_amount),
        commissionPct,
        appFee: orderAppFee(order),
      });
      cashShareByOrderId.set(row.order_id, share);
      cashEvents.push({ amount: share, completed_at: row.completed_at });
    }
    const cash = summarizeCashEarnings(cashEvents);
    const dailyRows = daily.rows.map((r) => ({
      day: r.day,
      total: Number(r.total ?? 0),
    }));
    for (const [day, total] of cash.daily) dailyRows.push({ day, total });

    const statsRow = orderStats.rows[0] ?? {};
    const ratingRow = driverRow.rows[0] ?? {};
    const userId = auth.driver.user_id ?? auth.user?.id ?? null;
    const [bonusRes, promoRes, bonusEntriesRes, bonusTotalRes, accountRes] = await Promise.all([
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
          ORDER BY created_at DESC, id DESC
          LIMIT $2 OFFSET $3`,
        [driverBonusAccount(driverId), bonusWindow.limit, bonusWindow.offset],
      ),
      query(
        "SELECT COUNT(*)::int AS total FROM tinulung_ledger_entries WHERE account = $1",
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
      payout_reserve: payoutReserve,
      effective_wallet: effectiveWallet,
      withdrawable: effectiveWallet,
      has_active_payout: payoutReserveInfo.activeCount > 0,
      promo: {
        received: promoReceived,
        amount: promoReceived ? Number(promoRes.rows[0].credit) || 0 : 0,
      },
      bonus_entries: bonusEntriesRes.rows.map(serializeLedgerEntry),
      bonus_entries_pagination: offsetPageMeta(
        bonusWindow.offset,
        bonusWindow.limit,
        bonusTotalRes.rows[0]?.total ?? 0,
        bonusEntriesRes.rows.length,
      ),
      account_balance: userId
        ? Number(accountRes.rows[0]?.balance ?? 0)
        : null,
      total_earned: Number(s.ledger_earned ?? 0) + cash.total,
      total_tips: Number(s.total_tips ?? 0),
      cash_earned: cash.total,
      refunded: Number(s.refunded ?? 0),
      earned_today: Number(s.earned_today ?? 0) + cash.today,
      earned_this_month: Number(s.earned_this_month ?? 0) + cash.thisMonth,
      trips_paid: Number(s.trips_paid ?? 0) + cash.trips,
      trips_today: Number(s.trips_today ?? 0) + cash.tripsToday,
      payout_available:
        effectiveWallet >= PAYOUT_MIN && payoutReserveInfo.activeCount === 0,
      payout_min: PAYOUT_MIN,
      payout_note: serverErr(lang, "srv.driver.payout_note"),
      series: buildEarningsSeries(dailyRows),
      recent_orders: recentOrders.rows.map((r) => ({
        order_id: r.order_id,
        service_type: r.service_type ?? null,
        variant: r.variant ?? null,
        payment_method: r.payment_method ?? null,
        pickup_address: r.pickup_address ?? null,
        destination_address: r.destination_address ?? null,
        completed_at:
          r.completed_at instanceof Date
            ? r.completed_at.toISOString()
            : (r.completed_at ?? null),
        // Tunai: bagian turunan potongan tercatat. Saldo/QRIS:
        // kredit bagi hasil ledger (harga barang dikeluarkan).
        driver_share:
          r.payment_method === "Tunai"
            ? (cashShareByOrderId.get(r.order_id) ?? 0)
            : Number(r.ledger_driver_share ?? 0),
        tip: Number(r.tip ?? 0),
      })),
      stats: completionStats(statsRow.completed_count, statsRow.cancelled_count),
      rating_avg:
        ratingRow.rating_avg == null ? null : Number(ratingRow.rating_avg),
      rating_count: Number(ratingRow.rating_count ?? 0),
      recent_orders_pagination: offsetPageMeta(
        ordersWindow.offset,
        ordersWindow.limit,
        recentOrdersTotalRes.rows[0]?.total ?? 0,
        recentOrders.rows.length,
      ),
      entries: recent.rows.map(serializeLedgerEntry),
      entries_pagination: offsetPageMeta(
        entriesWindow.offset,
        entriesWindow.limit,
        totalRes.rows[0]?.total ?? 0,
        recent.rows.length,
      ),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
