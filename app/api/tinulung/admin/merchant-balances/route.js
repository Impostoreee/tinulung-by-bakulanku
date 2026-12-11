// GET /api/tinulung/admin/merchant-balances — admin only.
// Saldo tiap merchant dari ledger MERCHANT_PAYABLE:<merchant_id>:
//   balance_payable = SUM(credit - debit) — hak bersih merchant yang
//     tercatat (kredit bersih order Saldo selesai, ref_type PAYMENT,
//     idempotency settle:<order_id>:merchant). Semua merchant tampil,
//     termasuk yang saldonya 0 / belum pernah ada mutasi.
//   total_net_earned = SUM(credit) ref_type PAYMENT di akun itu.
//   settled_orders = jumlah order yang kredit bersihnya tercatat.
//   total_commission = komisi yang BENAR-BENAR terkredit ke PLATFORM
//     (SUM credit-debit ref_type MERCHANT_COMMISSION) untuk order
//     merchant ini (join ref_id = orders.id, orders.merchant_id =
//     merchant). Dipilih dari ledger, bukan kolom orders, supaya yang
//     ditampilkan = uang yang tercatat masuk platform dan bisa diaudit
//     per entri (komisi order Saldo maupun tunai sama-sama terkredit
//     ke PLATFORM saat settle; yang belum settle tidak ikut terhitung).
//   total_commission_orders = pembanding audit: SUM
//     orders.merchant_commission_amount order COMPLETED merchant ini
//     (kolom migrasi 037). Selisih dengan total_commission menandakan
//     komisi tercatat di order tapi belum/tidak masuk ledger.
//   completed_orders = order merchant ini berstatus COMPLETED
//     (semua cara bayar).
// Agregat ledger/order/komisi dihitung di subquery terpisah supaya
// join tidak menggandakan baris (fan-out).
// TIDAK ada POST top-up/koreksi merchant di sini — belum diputuskan;
// halaman ini murni pemantauan saldo + mutasi.
import {
  ok,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT m.id, m.nama, m.alamat, m.telepon, m.status, m.aktif,
              m.commission_percent, m.created_at,
              COALESCE(led.balance_payable, 0)::bigint AS balance_payable,
              COALESCE(led.total_net_earned, 0)::bigint AS total_net_earned,
              COALESCE(led.settled_orders, 0)::int AS settled_orders,
              led.last_settled_at,
              COALESCE(ord.completed_orders, 0)::int AS completed_orders,
              COALESCE(ord.total_commission_orders, 0)::bigint AS total_commission_orders,
              COALESCE(com.total_commission, 0)::bigint AS total_commission
         FROM tinulung_food_merchants m
         LEFT JOIN (
           SELECT account,
                  SUM(credit - debit) AS balance_payable,
                  SUM(credit) FILTER (WHERE ref_type = 'PAYMENT') AS total_net_earned,
                  COUNT(DISTINCT ref_id) FILTER (WHERE ref_type = 'PAYMENT' AND credit > 0) AS settled_orders,
                  MAX(created_at) FILTER (WHERE ref_type = 'PAYMENT' AND credit > 0) AS last_settled_at
             FROM tinulung_ledger_entries
            WHERE account LIKE 'MERCHANT_PAYABLE:%'
            GROUP BY account
         ) led ON led.account = 'MERCHANT_PAYABLE:' || m.id
         LEFT JOIN (
           SELECT merchant_id,
                  COUNT(*) FILTER (WHERE status = 'COMPLETED') AS completed_orders,
                  SUM(merchant_commission_amount) FILTER (WHERE status = 'COMPLETED') AS total_commission_orders
             FROM tinulung_orders
            WHERE merchant_id IS NOT NULL
            GROUP BY merchant_id
         ) ord ON ord.merchant_id = m.id
         LEFT JOIN (
           SELECT o.merchant_id,
                  SUM(le.credit - le.debit) AS total_commission
             FROM tinulung_ledger_entries le
             JOIN tinulung_orders o ON o.id::text = le.ref_id
            WHERE le.account = 'PLATFORM'
              AND le.ref_type = 'MERCHANT_COMMISSION'
              AND o.merchant_id IS NOT NULL
            GROUP BY o.merchant_id
         ) com ON com.merchant_id = m.id
        ORDER BY balance_payable DESC, m.created_at ASC`,
    );
    const merchants = rows.map((r) => ({
      id: r.id,
      name: r.nama ?? null,
      address: r.alamat ?? null,
      phone: r.telepon ?? null,
      status: r.status ?? null,
      is_active: r.aktif ?? null,
      commission_percent:
        r.commission_percent == null ? null : Number(r.commission_percent),
      balance_payable: Number(r.balance_payable) || 0,
      total_net_earned: Number(r.total_net_earned) || 0,
      settled_orders: Number(r.settled_orders) || 0,
      last_settled_at: r.last_settled_at ?? null,
      completed_orders: Number(r.completed_orders) || 0,
      total_commission: Number(r.total_commission) || 0,
      total_commission_orders: Number(r.total_commission_orders) || 0,
      created_at: r.created_at ?? null,
    }));
    return ok({
      merchants,
      summary: {
        merchants_total: merchants.length,
        merchants_with_balance: merchants.filter((m) => m.balance_payable > 0).length,
        total_payable: merchants.reduce((s, m) => s + m.balance_payable, 0),
        total_commission: merchants.reduce((s, m) => s + m.total_commission, 0),
        completed_orders: merchants.reduce((s, m) => s + m.completed_orders, 0),
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
