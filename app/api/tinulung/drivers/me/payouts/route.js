// GET /api/tinulung/drivers/me/payouts — daftar penarikan milik
//   sendiri, terbaru dulu (paginasi). POST yang sama — minta penarikan.
// Auth: sesi DRIVER (driver_id dari sesi — anti-IDOR).
// Aturan:
//   - amount integer, min Rp25.000, maks = withdrawable saat itu =
//     dompet DRIVER_PAYABLE saja; saldo bonus TIDAK bisa ditarik
//     (Andrea 11 Des 2026) (bila kurang -> 409 INSUFFICIENT).
//   - Hanya boleh ada SATU permintaan REQUESTED aktif per driver
//     (bila ada -> 409 HAS_ACTIVE_REQUEST).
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
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { driverBonusAccount } from "../../../../../lib/tinulung-driver-balance.js";

export const PAYOUT_MIN = 25000;

function serializePayout(row) {
  if (!row) return null;
  return {
    id: row.id,
    driver_id: row.driver_id,
    amount: Number(row.amount) || 0,
    bank_name: row.bank_name ?? null,
    account_number: row.account_number ?? null,
    account_holder: row.account_holder ?? null,
    status: row.status ?? null,
    admin_note: row.admin_note ?? null,
    requested_at: row.requested_at ?? null,
    reviewed_at: row.reviewed_at ?? null,
  };
}

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  const params = new URL(request.url).searchParams;
  const { page, limit, offset } = pagination(params);
  try {
    const [rowsRes, totalRes, balance, bonus] = await Promise.all([
      query(
        `SELECT * FROM tinulung_driver_payouts
          WHERE driver_id = $1
          ORDER BY requested_at DESC
          LIMIT $2 OFFSET $3`,
        [driverId, limit, offset],
      ),
      query(
        "SELECT COUNT(*)::int AS total FROM tinulung_driver_payouts WHERE driver_id = $1",
        [driverId],
      ),
      ledgerBalance(query, `DRIVER_PAYABLE:${driverId}`),
      ledgerBalance(query, driverBonusAccount(driverId)),
    ]);
    const activeRes = await query(
      `SELECT id FROM tinulung_driver_payouts
        WHERE driver_id = $1 AND status = 'REQUESTED' LIMIT 1`,
      [driverId],
    );
    return ok({
      payouts: rowsRes.rows.map(serializePayout),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
      balance_payable: balance,
      wallet: balance,
      bonus,
      withdrawable: balance,
      payout_min: PAYOUT_MIN,
      has_active_request: activeRes.rows.length > 0,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const driverId = auth.driver.id;
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const amount = Number(body?.amount);
  const bankName =
    typeof body?.bank_name === "string" ? body.bank_name.trim() : "";
  const accountNumber =
    typeof body?.account_number === "string"
      ? body.account_number.trim()
      : "";
  const accountHolder =
    typeof body?.account_holder === "string"
      ? body.account_holder.trim()
      : "";
  if (!Number.isInteger(amount) || amount < PAYOUT_MIN) {
    return fail(
      serverErr(lang, "srv.driver.payout_amount_invalid"),
      400,
      "INVALID_AMOUNT",
    );
  }
  if (!bankName || !accountNumber || !accountHolder) {
    return fail(
      serverErr(lang, "srv.driver.payout_bank_required"),
      400,
      "BANK_REQUIRED",
    );
  }
  try {
    const balance = await ledgerBalance(
      query,
      `DRIVER_PAYABLE:${driverId}`,
    );
    if (amount > balance) {
      return fail(
        serverErr(lang, "srv.driver.payout_insufficient"),
        409,
        "INSUFFICIENT",
      );
    }
    const active = await query(
      `SELECT id FROM tinulung_driver_payouts
        WHERE driver_id = $1 AND status = 'REQUESTED' LIMIT 1`,
      [driverId],
    );
    if (active.rows.length > 0) {
      return fail(
        serverErr(lang, "srv.driver.payout_has_active"),
        409,
        "HAS_ACTIVE_REQUEST",
      );
    }
    const { rows } = await query(
      `INSERT INTO tinulung_driver_payouts
         (driver_id, amount, bank_name, account_number, account_holder)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [driverId, amount, bankName, accountNumber, accountHolder],
    );
    const bonus = await ledgerBalance(query, driverBonusAccount(driverId));
    return ok(
      {
        payout: serializePayout(rows[0]),
        balance_payable: balance,
        wallet: balance,
        bonus,
        withdrawable: balance,
      },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
