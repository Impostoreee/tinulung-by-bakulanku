// POST /api/tinulung/drivers/me/deposit-topup — top up DOMPET driver
// (DRIVER_PAYABLE, kantong yang sama dengan penghasilan) dari Saldo
// (CUSTOMER_WALLET) akun user yang sama. Auth: sesi DRIVER.
// Body: { amount, idempotency_key } — kunci WAJIB dari klien supaya
// retry tidak mendebit dua kali; UI memegang kunci yang sama selama
// satu percobaan (nominal sama), kunci baru hanya sesudah sukses
// atau nominal berubah. Amount diparsing ketat bersama UI
// (tinulung-rupiah-amount.js): 25000 / "25.000" sah; "1e5",
// "-50000", "10000.5" ditolak 400 INVALID_AMOUNT. Min Rp10.000,
// maks Rp10.000.000.
// Saldo pelanggan kurang -> 402 INSUFFICIENT_BALANCE
// { required, balance, shortfall }. Kunci sama + jumlah beda ->
// 409 IDEMPOTENCY_CONFLICT. Replay kunci+jumlah sama -> 200 dengan
// replayed: true, tanpa debit baru. Atomik satu transaksi
// (transferCustomerWalletToDriverWallet di tinulung-helpers.js).
// Status driver (poin 3): top up HANYA driver APPROVED —
// PENDING/REJECTED/SUSPENDED ditolak 403 DRIVER_NOT_APPROVED
// supaya tidak mengitari syarat persetujuan. Status dibaca di
// dalam transaksi yang sama sebelum uang bergerak; replay kunci
// lama milik driver yang kini tidak APPROVED ikut ditolak (tidak
// ada debit baru, hasil lama tetap tercatat di ledger).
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
import { isAmountFormatError } from "../../../../../lib/tinulung-rupiah-amount.js";
import { driverCanTopup } from "../../../../../lib/tinulung-driver-payout-account.js";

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
    // Bentuk tulisan salah ("1e5", "-50000", "10000.5") dibedakan
    // dari jumlah di luar rentang supaya pesannya jelas; nominal
    // tidak pernah diubah diam-diam (parsing ketat bersama UI).
    const formatError = isAmountFormatError({ ok: false, code: validated.reason });
    return fail(
      serverErr(
        lang,
        formatError ? "srv.driver.amount_format_invalid" : "srv.driver.topup_amount_invalid",
      ),
      400,
      "INVALID_AMOUNT",
      {
        min: DRIVER_TOPUP_MIN,
        max: DRIVER_TOPUP_MAX,
        reason: validated.reason ?? null,
      },
    );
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
    const result = await withTransaction(async (client) => {
      const driverRes = await client.query(
        "SELECT status FROM tinulung_drivers WHERE id = $1 LIMIT 1",
        [driverId],
      );
      const driverStatus = driverRes.rows[0]?.status ?? null;
      if (!driverCanTopup(driverStatus)) {
        const e = new Error("DRIVER_NOT_APPROVED");
        e.code = "DRIVER_NOT_APPROVED";
        e.driver_status = driverStatus;
        throw e;
      }
      return transferCustomerWalletToDriverWallet(client, {
        userId,
        driverId,
        amount: validated.amount,
        key: validated.key,
      });
    });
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
    if (err.code === "DRIVER_NOT_APPROVED") {
      return fail(serverErr(lang, "srv.driver.topup_not_approved"), 403, "DRIVER_NOT_APPROVED", {
        driver_status: err.driver_status ?? null,
      });
    }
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
