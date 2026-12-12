// POST /api/tinulung/drivers/me/deposit-topup — top up DOMPET driver
// (DRIVER_PAYABLE, kantong yang sama dengan penghasilan) dari Saldo
// (CUSTOMER_WALLET) akun user yang sama. Auth: sesi DRIVER.
// Body: { amount, idempotency_key } — kunci WAJIB dari klien supaya
// retry tidak mendebit dua kali. Min Rp10.000, maks Rp10.000.000.
// Saldo pelanggan kurang -> 402 INSUFFICIENT_BALANCE
// { required, balance, shortfall }. Kunci sama + jumlah beda ->
// 409 IDEMPOTENCY_CONFLICT. Replay kunci+jumlah sama -> 200 dengan
// replayed: true, tanpa debit baru. Atomik satu transaksi
// (transferCustomerWalletToDriverWallet di tinulung-helpers.js).
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
  transferCustomerWalletToDriverWallet,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  validateDriverTopup,
  DRIVER_TOPUP_MIN,
  DRIVER_TOPUP_MAX,
} from "../../../../../lib/tinulung-driver-balance.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  const body = await readJson(request);
  const validated = validateDriverTopup({
    amount: body.amount,
    idempotencyKey: body.idempotency_key,
  });
  if (!validated.ok && validated.code === "IDEMPOTENCY_KEY_REQUIRED") {
    return fail(
      serverErr(lang, "srv.driver.topup_key_required"),
      400,
      "IDEMPOTENCY_KEY_REQUIRED",
    );
  }
  if (!validated.ok) {
    return fail(serverErr(lang, "srv.driver.topup_amount_invalid"), 400, "INVALID_AMOUNT", {
      min: DRIVER_TOPUP_MIN,
      max: DRIVER_TOPUP_MAX,
    });
  }
  try {
    // User pemilik dompet pelanggan: dari sesi; fallback baris driver
    // (sesi lama bisa saja belum membawa user_id di auth.driver).
    let userId = auth.driver.user_id ?? auth.user?.id ?? null;
    if (!userId) {
      const { rows } = await query(
        "SELECT user_id FROM tinulung_drivers WHERE id = $1 LIMIT 1",
        [driverId],
      );
      userId = rows[0]?.user_id ?? null;
    }
    if (!userId) {
      return fail(serverErr(lang, "srv.driver.topup_user_missing"), 409, "USER_NOT_LINKED");
    }
    const result = await withTransaction((client) =>
      transferCustomerWalletToDriverWallet(client, {
        userId,
        driverId,
        amount: validated.amount,
        key: validated.key,
      }),
    );
    return ok(
      {
        amount: result.amount,
        wallet: result.wallet,
        bonus: result.bonus,
        payout_reserve: result.payout_reserve,
        effective_wallet: result.effective_wallet,
        withdrawable: result.withdrawable,
        customer_wallet_balance: result.customer_wallet_balance,
        replayed: result.replayed,
      },
      result.replayed ? 200 : 201,
    );
  } catch (err) {
    if (err.code === "INSUFFICIENT_BALANCE") {
      return fail(serverErr(lang, "srv.driver.topup_insufficient"), 402, "INSUFFICIENT_BALANCE", {
        required: err.required,
        balance: err.balance,
        shortfall: err.shortfall,
      });
    }
    if (err.code === "IDEMPOTENCY_CONFLICT") {
      return fail(serverErr(lang, "srv.driver.topup_conflict"), 409, "IDEMPOTENCY_CONFLICT");
    }
    return dbErrorResponse(err, lang);
  }
}
