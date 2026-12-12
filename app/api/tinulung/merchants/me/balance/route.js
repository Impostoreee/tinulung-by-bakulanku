// GET /api/tinulung/merchants/me/balance — saldo + riwayat uang
// warung (sesi MERCHANT, Batch D). KHUSUS OWNER (Batch F): MANAGER/
// STAFF outlet itu ditolak 403, outlet tanpa akses 404. Query
// opsional: ?merchant_id= untuk satu outlet; tanpa itu semua outlet
// MILIK sesi digabung (outlet staf tidak ikut). Akun ledger yang
// dibaca hanya MERCHANT_PAYABLE:<merchant_id milik sesi>.
// SUSPENDED tetap boleh melihat saldonya.
//
// Respons: { merchant_id, balance, today_in, entries: [...] }
//   balance  = SUM(credit - debit) ledger MERCHANT_PAYABLE miliknya
//              (kredit bersih order Saldo/QRIS yang selesai; order
//              Tunai TIDAK masuk saldo — driver membayar bersih
//              tunai di warung).
//   today_in = kredit bersih hari ini (Asia/Jakarta) dari ledger
//              yang sama: SUM(credit - debit) entri hari ini.
//   entries  = gabungan terbaru dulu, satu halaman (query
//              ?limit= bawaan 50 maks 100 & ?offset= bawaan 0):
//              entries_pagination { limit, offset, total, has_more }
//              menyertai supaya batas halaman tidak senyap.
//     - mutasi ledger MERCHANT_PAYABLE (kind SALDO_CREDIT,
//       SALDO_DEBIT bila amount negatif, atau PAYOUT khusus debit
//       pencairan ref_type PAYOUT supaya UI melabelinya
//       "Pencairan", bukan generik "Saldo berkurang" — bug sisa B),
//       amount = credit - debit, dilengkapi rincian order asal
//       (food_total/commission_*/net_amount/payment_method) bila
//       ref_id menunjuk order miliknya;
//     - order Tunai COMPLETED miliknya sebagai baris info
//       (kind CASH_PAID_BY_DRIVER, amount 0, net_amount = talangan
//       bersih yang dibayar driver di warung, created_at = waktu
//       order selesai/terakhir diperbarui).
// Kolom merchant_*_amount dst. dari migrasi 037 diasumsikan sudah
// diterapkan sebelum deploy (pola batch sebelumnya); order lama yang
// kolomnya kosong dihitung fallback dari fare_snapshot.food_order
// dengan komisi 10%. Merchant tanpa entri -> balance/today_in 0,
// entries [] (bukan error). Tanpa tombol tarik/pencairan di sini —
// pencairan H+1 menyusul Batch E.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { listAccessibleMerchants } from "../../../../../lib/tinulung-merchant-access.js";
import { parseFoodOrder } from "../../../../../lib/tinulung-merchant-orders.js";

const ENTRY_LIMIT = 50;
const ENTRY_LIMIT_MAX = 100;
const ENTRY_OFFSET_MAX = 10000;

// limit/offset dari query, dijepit ke rentang wajar (nilai rusak =
// bawaan). Bukan aturan uang — hanya ukuran halaman riwayat.
function entryPagination(params) {
  const rawLimit = parseInt(params.get("limit") || "", 10);
  const rawOffset = parseInt(params.get("offset") || "", 10);
  return {
    limit: Number.isFinite(rawLimit)
      ? Math.min(ENTRY_LIMIT_MAX, Math.max(1, rawLimit))
      : ENTRY_LIMIT,
    offset: Number.isFinite(rawOffset)
      ? Math.min(ENTRY_OFFSET_MAX, Math.max(0, rawOffset))
      : 0,
  };
}
const DEFAULT_COMMISSION_PERCENT = 10;

function numOrNull(v) {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Rincian uang satu order untuk baris riwayat: kolom snapshot 037
// didahulukan; order lama tanpa kolom dihitung dari total makanan
// fare_snapshot (komisi 10%, bersih = total - komisi).
function orderMoney(row) {
  const food = parseFoodOrder(row);
  const foodTotal =
    numOrNull(row?.merchant_food_total) ?? numOrNull(food?.total);
  const percent =
    numOrNull(row?.merchant_commission_percent) ??
    (foodTotal != null ? DEFAULT_COMMISSION_PERCENT : null);
  let commission = numOrNull(row?.merchant_commission_amount);
  if (commission == null && foodTotal != null && percent != null) {
    commission = Math.round((foodTotal * percent) / 100);
  }
  let net = numOrNull(row?.merchant_net_amount);
  if (net == null && foodTotal != null && commission != null) {
    net = foodTotal - commission;
  }
  return {
    food_total: foodTotal,
    commission_percent: percent,
    commission_amount: commission,
    net_amount: net,
  };
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const merchantIdParam = params.get("merchant_id");
  const { limit, offset } = entryPagination(params);
  try {
    const accessible = await listAccessibleMerchants(auth.user);
    const owned = accessible.filter((m) => m.access_role === "OWNER");
    const selected = merchantIdParam
      ? owned.filter((m) => m.id === merchantIdParam)
      : owned;
    if (merchantIdParam && selected.length === 0) {
      const asStaff = accessible.some((m) => m.id === merchantIdParam);
      return asStaff
        ? fail(serverErr(lang, "srv.merchant.role_forbidden"), 403, "MERCHANT_ROLE_FORBIDDEN")
        : fail(serverErr(lang, "srv.merchant.not_found"), 404, "NOT_FOUND");
    }
    if (!merchantIdParam && owned.length === 0 && accessible.length > 0) {
      return fail(serverErr(lang, "srv.merchant.role_forbidden"), 403, "MERCHANT_ROLE_FORBIDDEN");
    }
    const merchantIds = selected.map((m) => m.id);
    if (merchantIds.length === 0) {
      return ok({
        merchant_id: null,
        balance: 0,
        today_in: 0,
        entries: [],
        entries_pagination: { limit, offset, total: 0, has_more: false },
      });
    }
    const accounts = merchantIds.map((id) => `MERCHANT_PAYABLE:${id}`);

    // Halaman gabungan dua sumber: ambil offset+limit+1 teratas dari
    // TIAP sumber (cukup untuk halaman ini + penanda has_more),
    // gabung-urutkan, lalu potong offset..offset+limit. Total =
    // hitungan kedua sumber.
    const fetchLimit = offset + limit + 1;
    const [summaryRes, ledgerRes, cashRes, ledgerCountRes, cashCountRes] = await Promise.all([
      query(
        `SELECT
           COALESCE(SUM(credit - debit), 0)::bigint AS balance,
           COALESCE(SUM(credit - debit) FILTER (
             WHERE (created_at AT TIME ZONE 'Asia/Jakarta')::date
                   = (now() AT TIME ZONE 'Asia/Jakarta')::date
           ), 0)::bigint AS today_in
         FROM tinulung_ledger_entries
         WHERE account = ANY ($1::text[])`,
        [accounts],
      ),
      query(
        `SELECT le.id, le.ref_id, le.ref_type, le.credit, le.debit, le.created_at,
                o.id AS order_row_id, o.payment_method,
                o.merchant_food_total, o.merchant_commission_percent,
                o.merchant_commission_amount, o.merchant_net_amount,
                o.fare_snapshot
           FROM tinulung_ledger_entries le
           LEFT JOIN tinulung_orders o
             ON o.id::text = le.ref_id
            AND o.merchant_id = ANY ($2::uuid[])
          WHERE le.account = ANY ($1::text[])
          ORDER BY le.created_at DESC, le.id DESC
          LIMIT $3`,
        [accounts, merchantIds, fetchLimit],
      ),
      query(
        `SELECT id, payment_method, merchant_food_total,
                merchant_commission_percent, merchant_commission_amount,
                merchant_net_amount, fare_snapshot, created_at, updated_at
           FROM tinulung_orders
          WHERE merchant_id = ANY ($1::uuid[])
            AND status = 'COMPLETED'
            AND lower(COALESCE(payment_method, '')) IN ('tunai', 'cash')
          ORDER BY updated_at DESC, id DESC
          LIMIT $2`,
        [merchantIds, fetchLimit],
      ),
      query(
        `SELECT COUNT(*)::bigint AS total
           FROM tinulung_ledger_entries
          WHERE account = ANY ($1::text[])`,
        [accounts],
      ),
      query(
        `SELECT COUNT(*)::bigint AS total
           FROM tinulung_orders
          WHERE merchant_id = ANY ($1::uuid[])
            AND status = 'COMPLETED'
            AND lower(COALESCE(payment_method, '')) IN ('tunai', 'cash')`,
        [merchantIds],
      ),
    ]);

    const ledgerEntries = ledgerRes.rows.map((row) => {
      const amount = (Number(row.credit) || 0) - (Number(row.debit) || 0);
      const money = row.order_row_id
        ? orderMoney(row)
        : {
            food_total: null,
            commission_percent: null,
            commission_amount: null,
            net_amount: null,
          };
      return {
        id: row.id,
        order_id: row.order_row_id ?? row.ref_id ?? null,
        created_at: row.created_at ?? null,
        ...money,
        payment_method: row.payment_method ?? null,
        kind:
          amount < 0 && row.ref_type === "PAYOUT"
            ? "PAYOUT"
            : amount < 0
              ? "SALDO_DEBIT"
              : "SALDO_CREDIT",
        amount,
      };
    });

    const cashEntries = cashRes.rows.map((row) => ({
      id: `cash:${row.id}`,
      order_id: row.id,
      created_at: row.updated_at ?? row.created_at ?? null,
      ...orderMoney(row),
      payment_method: row.payment_method ?? null,
      kind: "CASH_PAID_BY_DRIVER",
      amount: 0,
    }));

    const merged = [...ledgerEntries, ...cashEntries].sort((a, b) => {
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
      if (tb !== ta) return tb - ta;
      // Seri waktu sama: urutan stabil antarhalaman (id menurun).
      return String(b.id).localeCompare(String(a.id));
    });
    const entries = merged.slice(offset, offset + limit);
    const total =
      Number(ledgerCountRes.rows[0]?.total ?? 0) +
      Number(cashCountRes.rows[0]?.total ?? 0);

    return ok({
      merchant_id: merchantIdParam || null,
      balance: Number(summaryRes.rows[0]?.balance ?? 0),
      today_in: Number(summaryRes.rows[0]?.today_in ?? 0),
      entries,
      entries_pagination: {
        limit,
        offset,
        total,
        has_more: offset + entries.length < total,
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
