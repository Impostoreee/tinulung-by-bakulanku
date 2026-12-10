// GET /api/tinulung/wallet/transactions — riwayat mutasi dompet dari
// SERVER (ledger tinulung_ledger_entries), bukan dari perangkat.
// Auth: sesi CUSTOMER (hanya akun sendiri; admin boleh ?customer_id=
// untuk melihat akun pelanggan). Paginasi ?page=&limit= (maks 100).
// Filter opsional ?ref_type=PAYMENT|REFUND|TOPUP.
// Setiap baris: { id, entry_type, ref_type, ref_id, amount (bertanda:
// + masuk / - keluar), description, created_at } + balance saat ini.
// amount TIDAK PERNAH membeberkan bagi hasil driver / komisi platform:
// entri yang terlihat di sini hanya sisi CUSTOMER_WALLET akun sendiri.
// Entri top-up PENDING_GATEWAY (credit 0, debit 0) tetap tampil dengan
// amount 0 + description-nya, supaya riwayat jujur (tidak disembunyikan).
import { ok, fail, pagination, pageMeta, serializeLedgerEntry, ledgerBalance, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer, isAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

const REF_TYPES = ["PAYMENT", "REFUND", "TOPUP"];

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const customerId = params.get("customer_id") || auth.customer.id;
  if (customerId !== auth.customer.id && !await isAdmin(request)) {
    return fail(serverErr(lang, "srv.wallet.tx_forbidden"), 403, "FORBIDDEN");
  }
  const { page, limit, offset } = pagination(params);
  const refType = (params.get("ref_type") || "").toUpperCase();
  if (refType && !REF_TYPES.includes(refType)) {
    return fail(serverErr(lang, "srv.wallet.tx_ref_type", { types: REF_TYPES.join(", ") }), 400, "INVALID_REF_TYPE");
  }
  const account = `CUSTOMER_WALLET:${customerId}`;
  const where = ["account = $1"];
  const values = [account];
  if (refType) {
    values.push(refType);
    where.push(`ref_type = $${values.length}`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  try {
    const [totalRes, rowsRes, balance] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total FROM tinulung_ledger_entries ${whereSql}`, values),
      query(
        `SELECT * FROM tinulung_ledger_entries ${whereSql}
          ORDER BY created_at DESC
          LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      ),
      ledgerBalance(query, account),
    ]);
    return ok({
      customer_id: customerId,
      balance,
      currency: "IDR",
      transactions: rowsRes.rows.map(serializeLedgerEntry),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
