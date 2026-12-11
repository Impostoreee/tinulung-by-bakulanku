// GET /api/tinulung/wallet/payouts — daftar penarikan saldo milik
//   sendiri, terbaru dulu (paginasi). POST yang sama — minta penarikan.
// Auth: sesi CUSTOMER (customer_id dari sesi — anti-IDOR; customer_id
//   di body diabaikan).
// Aturan (Andrea 11 Des 2026, meniru penarikan driver):
//   - amount integer, min Rp25.000, maks = saldo CUSTOMER_WALLET saat
//     itu (bila kurang -> 409 INSUFFICIENT). Tanpa biaya penarikan.
//   - bank_name + account_number + account_holder wajib.
//   - Hanya boleh ada SATU permintaan PENDING per pelanggan
//     (bila ada -> 409 HAS_ACTIVE_REQUEST; dijaga juga unique index
//     parsial migrasi 033).
//   - Saldo TIDAK dipotong saat request — baru dipotong saat admin
//     menandai dibayar (review PAID). Transfer bank dilakukan admin
//     secara manual di luar aplikasi.
import {
  ok,
  fail,
  pagination,
  pageMeta,
  ledgerBalance,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  CUSTOMER_PAYOUT_MIN,
  serializeCustomerPayout,
} from "../../../../lib/tinulung-customer-payouts.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const customerId = auth.customer.id;
  const params = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(params);
  try {
    const [rowsRes, totalRes, balance] = await Promise.all([
      query(
        `SELECT * FROM tinulung_customer_payouts
          WHERE customer_id = $1
          ORDER BY created_at DESC
          LIMIT $2 OFFSET $3`,
        [customerId, limit, offset],
      ),
      query(
        "SELECT COUNT(*)::int AS total FROM tinulung_customer_payouts WHERE customer_id = $1",
        [customerId],
      ),
      ledgerBalance(query, `CUSTOMER_WALLET:${customerId}`),
    ]);
    const activeRes = await query(
      `SELECT id FROM tinulung_customer_payouts
        WHERE customer_id = $1 AND status = 'PENDING' LIMIT 1`,
      [customerId],
    );
    return ok({
      payouts: rowsRes.rows.map(serializeCustomerPayout),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
      balance,
      payout_min: CUSTOMER_PAYOUT_MIN,
      has_active_request: activeRes.rows.length > 0,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const customerId = auth.customer.id;
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const amount = Number(body?.amount);
  const bankName =
    typeof body?.bank_name === "string" ? body.bank_name.trim().slice(0, 100) : "";
  const accountNumber =
    typeof body?.account_number === "string"
      ? body.account_number.trim().slice(0, 50)
      : "";
  const accountHolder =
    typeof body?.account_holder === "string"
      ? body.account_holder.trim().slice(0, 100)
      : "";
  if (!Number.isInteger(amount) || amount < CUSTOMER_PAYOUT_MIN) {
    return fail(
      serverErr(lang, "srv.wallet.payout_amount_invalid"),
      400,
      "INVALID_AMOUNT",
    );
  }
  if (!bankName || !accountNumber || !accountHolder) {
    return fail(
      serverErr(lang, "srv.wallet.payout_bank_required"),
      400,
      "BANK_REQUIRED",
    );
  }
  try {
    const balance = await ledgerBalance(query, `CUSTOMER_WALLET:${customerId}`);
    if (amount > balance) {
      return fail(
        serverErr(lang, "srv.wallet.payout_insufficient"),
        409,
        "INSUFFICIENT",
      );
    }
    const active = await query(
      `SELECT id FROM tinulung_customer_payouts
        WHERE customer_id = $1 AND status = 'PENDING' LIMIT 1`,
      [customerId],
    );
    if (active.rows.length > 0) {
      return fail(
        serverErr(lang, "srv.wallet.payout_has_active"),
        409,
        "HAS_ACTIVE_REQUEST",
      );
    }
    const { rows } = await query(
      `INSERT INTO tinulung_customer_payouts
         (customer_id, amount, bank_name, account_number, account_holder)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [customerId, amount, bankName, accountNumber, accountHolder],
    );
    return ok({ payout: serializeCustomerPayout(rows[0]), balance }, 201);
  } catch (err) {
    // Balapan dua permintaan bersamaan: unique index parsial
    // (satu PENDING per pelanggan) menolak yang kedua.
    if (err && err.code === "23505") {
      return fail(
        serverErr(lang, "srv.wallet.payout_has_active"),
        409,
        "HAS_ACTIVE_REQUEST",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
