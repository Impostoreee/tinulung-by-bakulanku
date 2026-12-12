// GET /api/tinulung/admin/driver-balances — admin only.
// Saldo tiap driver dari ledger dua kantong (Andrea 11 Des 2026):
//   balance_payable = wallet = dompet DRIVER_PAYABLE:<driver_id>
//     (bagi hasil 95% per trip yang dibayar Saldo + tip Saldo 100% +
//     top up driver/admin - potongan Tunai - penarikan).
//   bonus = DRIVER_BONUS:<driver_id> (promo; tidak bisa ditarik).
//   payout_reserve = total REQUESTED tertahan (klaster D);
//   withdrawable = effective_wallet = wallet - payout_reserve.
//   total_earned = SUM(credit) ref_type PAYMENT (trip saja; top-up
//     manual ref_type TOPUP tidak ikut di sini).
//   trips_paid, last_earning_at.
// POST /api/tinulung/admin/driver-balances — top-up / koreksi manual
// ke DOMPET driver (DRIVER_PAYABLE, perilaku existing tidak berubah).
//   Body { driver_id, amount, note?, kind?: "topup"|"deduction" }
//   kind "topup" (default): credit ref_type TOPUP, note opsional.
//   kind "deduction": DEBIT ref_type DEDUCTION — note WAJIB min 3
//     karakter, saldo EFEKTIF (dompet - reserve payout) harus >=
//     amount (bila kurang -> 409; koreksi admin tidak boleh memakan
//     jumlah yang tertahan permintaan penarikan).
//   Keduanya: amount Rp1.000–Rp10.000.000, driver harus APPROVED,
//   idempotency key unik per aksi (aman dari klik ganda).
import { randomUUID } from "crypto";
import {
  ok,
  fail,
  serializeDriver,
  insertLedger,
  lockDriverBalance,
  driverBalanceSnapshot,
  driverActiveTripReserve,
  dbErrorResponse,
} from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../lib/tinulung-db.js";

const TOPUP_MIN = 1000;
const TOPUP_MAX = 10000000;

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT d.*,
              COALESCE(SUM(le.credit - le.debit), 0)::bigint AS balance_payable,
              COALESCE(SUM(le.credit) FILTER (WHERE le.ref_type = 'PAYMENT'), 0)::bigint AS total_earned,
              COUNT(DISTINCT le.ref_id) FILTER (WHERE le.ref_type = 'PAYMENT' AND le.credit > 0)::int AS trips_paid,
              MAX(le.created_at) FILTER (WHERE le.ref_type = 'PAYMENT' AND le.credit > 0) AS last_earning_at,
              COALESCE((SELECT SUM(b.credit - b.debit) FROM tinulung_ledger_entries b
                         WHERE b.account = 'DRIVER_BONUS:' || d.id), 0)::bigint AS bonus,
              COALESCE((SELECT SUM(p.amount) FROM tinulung_driver_payouts p
                         WHERE p.driver_id = d.id AND p.status = 'REQUESTED'), 0)::bigint AS payout_reserve
         FROM tinulung_drivers d
         LEFT JOIN tinulung_ledger_entries le
           ON le.account = 'DRIVER_PAYABLE:' || d.id
        GROUP BY d.id
        ORDER BY balance_payable DESC, d.created_at ASC`,
    );
    const drivers = rows.map((r) => ({
      ...serializeDriver(r, { selfOrAdmin: true }),
      balance_payable: Number(r.balance_payable) || 0,
      wallet: Number(r.balance_payable) || 0,
      bonus: Number(r.bonus) || 0,
      payout_reserve: Number(r.payout_reserve) || 0,
      effective_wallet: (Number(r.balance_payable) || 0) - (Number(r.payout_reserve) || 0),
      withdrawable: (Number(r.balance_payable) || 0) - (Number(r.payout_reserve) || 0),
      total_earned: Number(r.total_earned) || 0,
      trips_paid: Number(r.trips_paid) || 0,
      last_earning_at: r.last_earning_at ?? null,
    }));
    return ok({
      drivers,
      summary: {
        drivers_total: drivers.length,
        drivers_with_balance: drivers.filter((d) => d.balance_payable > 0).length,
        total_payable: drivers.reduce((s, d) => s + d.balance_payable, 0),
        total_earned: drivers.reduce((s, d) => s + d.total_earned, 0),
        total_bonus: drivers.reduce((s, d) => s + d.bonus, 0),
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const driverId =
    typeof body?.driver_id === "string" ? body.driver_id.trim() : "";
  const amount = Number(body?.amount);
  const note =
    typeof body?.note === "string" ? body.note.trim().slice(0, 200) : "";
  const kind =
    typeof body?.kind === "string" ? body.kind.toLowerCase() : "topup";
  const idempotencyKey =
    typeof body?.idempotency_key === "string" ? body.idempotency_key.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9:_-]{7,127}$/.test(idempotencyKey)) {
    return fail(serverErr(lang, "srv.admin.topup_duplicate"), 400, "IDEMPOTENCY_KEY_REQUIRED");
  }
  const isDeduction = kind === "deduction";
  if (!driverId) {
    return fail(
      serverErr(lang, "srv.admin.topup_driver_required"),
      400,
      "DRIVER_REQUIRED",
    );
  }
  if (kind !== "topup" && kind !== "deduction") {
    return fail(
      serverErr(lang, "srv.admin.balance_kind_invalid"),
      400,
      "INVALID_KIND",
    );
  }
  if (!Number.isInteger(amount) || amount < TOPUP_MIN || amount > TOPUP_MAX) {
    return fail(
      serverErr(lang, "srv.admin.topup_amount_invalid"),
      400,
      "INVALID_AMOUNT",
    );
  }
  if (isDeduction && note.length < 3) {
    return fail(
      serverErr(lang, "srv.admin.deduction_reason"),
      400,
      "REASON_REQUIRED",
    );
  }
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT id, name, status FROM tinulung_drivers WHERE id = $1 FOR UPDATE",
        [driverId],
      );
      const driver = rows[0];
      if (!driver) {
        const e = new Error("DRIVER_NOT_FOUND");
        e.code = "DRIVER_NOT_FOUND";
        throw e;
      }
      if (driver.status !== "APPROVED") {
        const e = new Error("DRIVER_NOT_APPROVED");
        e.code = "DRIVER_NOT_APPROVED";
        throw e;
      }
      await lockDriverBalance(client, driverId);
      const account = `DRIVER_PAYABLE:${driverId}`;
      const ledgerKey = `${isDeduction ? "admindeduct" : "admintopup"}:${driverId}:${idempotencyKey}`;
      const existing = await client.query(
        "SELECT * FROM tinulung_ledger_entries WHERE idempotency_key = $1 LIMIT 1",
        [ledgerKey],
      );
      if (existing.rows[0]) {
        const e0 = existing.rows[0];
        const same = e0.account === account &&
          (isDeduction ? Number(e0.debit) === amount : Number(e0.credit) === amount);
        if (!same) { const e = new Error("IDEMPOTENCY_CONFLICT"); e.code = "IDEMPOTENCY_CONFLICT"; throw e; }
        const snap0 = await driverBalanceSnapshot(client, driverId);
        return { driver, balance: snap0.wallet, snap: snap0, duplicate: true };
      }
      if (isDeduction) {
        const snapBefore = await driverBalanceSnapshot(client, driverId);
        const tripReserve = await driverActiveTripReserve(client, driverId);
        if (snapBefore.effective_wallet - tripReserve < amount) {
          const e = new Error("DEDUCTION_INSUFFICIENT");
          e.code = "DEDUCTION_INSUFFICIENT";
          throw e;
        }
        const entry = await insertLedger(client, {
          account,
          ref_type: "DEDUCTION",
          ref_id: driverId,
          debit: amount,
          idempotency_key: ledgerKey,
          description: `Koreksi saldo oleh admin: ${note}`,
        });
        if (!entry) {
          const e = new Error("TOPUP_DUPLICATE");
          e.code = "TOPUP_DUPLICATE";
          throw e;
        }
      } else {
        const entry = await insertLedger(client, {
          account,
          ref_type: "TOPUP",
          ref_id: driverId,
          credit: amount,
          idempotency_key: ledgerKey,
          description: `Top-up manual admin${note ? `: ${note}` : ""}`,
        });
        if (!entry) {
          const e = new Error("TOPUP_DUPLICATE");
          e.code = "TOPUP_DUPLICATE";
          throw e;
        }
      }
      const snap = await driverBalanceSnapshot(client, driverId);
      return { driver, balance: snap.wallet, snap };
    });
    return ok({
      driver_id: driverId,
      driver_name: result.driver.name,
      amount,
      kind: isDeduction ? "deduction" : "topup",
      balance: result.balance,
      wallet: result.snap.wallet,
      bonus: result.snap.bonus,
      payout_reserve: result.snap.payout_reserve,
      effective_wallet: result.snap.effective_wallet,
      withdrawable: result.snap.withdrawable,
    });
  } catch (err) {
    if (err.code === "DRIVER_NOT_FOUND") {
      return fail(
        serverErr(lang, "srv.admin.topup_driver_not_found"),
        404,
        "DRIVER_NOT_FOUND",
      );
    }
    if (err.code === "DRIVER_NOT_APPROVED") {
      return fail(
        serverErr(lang, "srv.admin.topup_driver_not_approved"),
        400,
        "DRIVER_NOT_APPROVED",
      );
    }
    if (err.code === "TOPUP_DUPLICATE") {
      return fail(
        serverErr(lang, "srv.admin.topup_duplicate"),
        409,
        "TOPUP_DUPLICATE",
      );
    }
    if (err.code === "DEDUCTION_INSUFFICIENT") {
      return fail(
        serverErr(lang, "srv.admin.deduction_insufficient"),
        409,
        "INSUFFICIENT",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
