// GET /api/tinulung/admin/merchant-balances/[id]/entries — admin only.
// Riwayat mutasi ledger akun MERCHANT_PAYABLE:<id>, terbaru dulu.
// Tiap baris pakai serializeLedgerEntry (amount bertanda: +masuk/-keluar)
// plus info order terkait bila ref_id menunjuk order yang masih ada
// (total makanan, persen + nominal komisi, bersih merchant, cara bayar
// — kolom migrasi 037); order: null bila tidak ketemu (mis. mutasi
// manual kelak). TIDAK ada kolom saldo berjalan — supaya tidak salah
// hitung lintas halaman (pola driver-balances).
import {
  ok,
  fail,
  pagination,
  pageMeta,
  serializeLedgerEntry,
  dbErrorResponse,
} from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";

export async function GET(request, { params }) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const merchantId = params?.id;
  const searchParams = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(searchParams);
  try {
    const merchantRes = await query(
      "SELECT id, nama, status FROM tinulung_food_merchants WHERE id = $1",
      [merchantId],
    );
    if (merchantRes.rows.length === 0) {
      return fail(
        serverErr(lang, "srv.food.merchant_not_found"),
        404,
        "MERCHANT_NOT_FOUND",
      );
    }
    const account = `MERCHANT_PAYABLE:${merchantId}`;
    const [rowsRes, totalRes] = await Promise.all([
      query(
        `SELECT le.*,
                o.id AS order_id,
                o.status AS order_status,
                o.payment_method AS order_payment_method,
                o.merchant_food_total AS order_food_total,
                o.merchant_commission_percent AS order_commission_percent,
                o.merchant_commission_amount AS order_commission_amount,
                o.merchant_net_amount AS order_net_amount
           FROM tinulung_ledger_entries le
           LEFT JOIN tinulung_orders o ON o.id::text = le.ref_id
          WHERE le.account = $1
          ORDER BY le.created_at DESC
          LIMIT $2 OFFSET $3`,
        [account, limit, offset],
      ),
      query(
        "SELECT COUNT(*)::int AS total FROM tinulung_ledger_entries WHERE account = $1",
        [account],
      ),
    ]);
    return ok({
      merchant: {
        id: merchantRes.rows[0].id,
        name: merchantRes.rows[0].nama,
        status: merchantRes.rows[0].status,
      },
      entries: rowsRes.rows.map((r) => ({
        ...serializeLedgerEntry(r),
        order: r.order_id
          ? {
              id: r.order_id,
              status: r.order_status ?? null,
              payment_method: r.order_payment_method ?? null,
              food_total:
                r.order_food_total == null ? null : Number(r.order_food_total),
              commission_percent:
                r.order_commission_percent == null
                  ? null
                  : Number(r.order_commission_percent),
              commission_amount:
                r.order_commission_amount == null
                  ? null
                  : Number(r.order_commission_amount),
              net_amount:
                r.order_net_amount == null ? null : Number(r.order_net_amount),
            }
          : null,
      })),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
