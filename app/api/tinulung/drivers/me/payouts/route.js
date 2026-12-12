// GET /api/tinulung/drivers/me/payouts — daftar penarikan milik
//   sendiri, terbaru dulu (paginasi). POST yang sama — minta penarikan.
// Auth: sesi DRIVER (driver_id dari sesi — anti-IDOR).
// Aturan:
//   - amount integer, min Rp25.000, maks = saldo EFEKTIF dompet
//     (dompet DRIVER_PAYABLE - reserve REQUESTED; saldo bonus TIDAK
//     bisa ditarik, Andrea 11 Des 2026) (bila kurang -> 409
//     INSUFFICIENT).
//   - Hanya boleh ada SATU permintaan REQUESTED aktif per driver
//     (bila ada -> 409 HAS_ACTIVE_REQUEST). Ditegakkan tiga lapis
//     (klaster D): transaksi + kunci advisory saldo driver yang sama
//     dengan gerbang accept/potongan Tunai/PAID, cek aktif di dalam
//     kunci itu, dan unique index parsial migrasi 047 sebagai jaring
//     terakhir (pelanggaran 23505 dipetakan ke HAS_ACTIVE_REQUEST).
//     Dua request bersamaan tidak bisa lolos dua-duanya.
//   - RESERVE: permintaan REQUESTED menahan jumlahnya — saldo
//     efektif untuk gerbang accept dan tarik berikutnya berkurang
//     sebesar itu (payout_reserve / effective_wallet / withdrawable
//     di respons). Saldo ledger TIDAK dipotong saat request — baru
//     dipotong saat admin menandai dibayar (review PAID, debit dari
//     reserve). Transfer bank dilakukan admin secara manual.
//   - Rekening (poin 3): bank dari daftar tetap bank Indonesia
//     umum, nomor hanya digit dengan panjang wajar per bank, nama
//     pemilik wajib terisi — validasi bersama UI di
//     tinulung-driver-payout-account.js; yang disimpan label bank
//     kanonis + nomor digit saja. Nama pemilik TIDAK wajib sama
//     KTP (keputusan menunggu Andrea).
//   - Status driver (poin 3): APPROVED normal; SUSPENDED/REJECTED
//     tetap bisa mengajukan penarikan saldo sisa, pencairan tetap
//     hanya sesudah admin menyetujui (PAID manual di atas — pilihan
//     aman sementara, keputusan Andrea menunggu); PENDING belum
//     bisa (403 PAYOUT_NOT_ELIGIBLE). GET menyertakan driver_status
//     + can_request_payout/can_topup supaya UI jujur tanpa menebak.
//   - Pembatalan REQUESTED oleh driver sendiri: endpoint terpisah
//     POST /drivers/me/payouts/[id]/cancel (poin 4).
import {
  ok,
  fail,
  pagination,
  pageMeta,
  driverBalanceSnapshot,
  driverActiveTripReserve,
  lockDriverBalance,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import { validatePayoutRequest } from "../../../../../lib/tinulung-driver-balance.js";
import {
  parseRupiahAmount,
  isAmountFormatError,
} from "../../../../../lib/tinulung-rupiah-amount.js";
import {
  validatePayoutBankAccount,
  driverCanRequestPayout,
  driverCanTopup,
} from "../../../../../lib/tinulung-driver-payout-account.js";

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
    cancelled_at: row.cancelled_at ?? null,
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
    const [rowsRes, totalRes, snap, activeRes, driverRes] = await Promise.all([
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
      driverBalanceSnapshot(query, driverId),
      query(
        `SELECT * FROM tinulung_driver_payouts
          WHERE driver_id = $1 AND status = 'REQUESTED'
          ORDER BY requested_at DESC LIMIT 1`,
        [driverId],
      ),
      query("SELECT status FROM tinulung_drivers WHERE id = $1 LIMIT 1", [
        driverId,
      ]),
    ]);
    const active = activeRes.rows[0] ?? null;
    const driverStatus = driverRes.rows[0]?.status ?? null;
    return ok({
      payouts: rowsRes.rows.map(serializePayout),
      pagination: pageMeta(page, limit, totalRes.rows[0]?.total ?? 0),
      balance_payable: snap.wallet,
      wallet: snap.wallet,
      bonus: snap.bonus,
      payout_reserve: snap.payout_reserve,
      effective_wallet: snap.effective_wallet,
      withdrawable: snap.withdrawable,
      payout_min: PAYOUT_MIN,
      has_active_request: Boolean(active),
      active_payout: active ? serializePayout(active) : null,
      driver_status: driverStatus,
      can_request_payout: driverCanRequestPayout(driverStatus),
      can_topup: driverCanTopup(driverStatus),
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
  // Parsing ketat bersama UI (tinulung-rupiah-amount.js): 25000 /
  // "25.000" sah; "1e5", "-50000", "10000.5", huruf/simbol ditolak
  // apa adanya — Number() lama menerima "1e5" sebagai 100000.
  const parsedAmount = parseRupiahAmount(body?.amount, { min: PAYOUT_MIN });
  const amount = parsedAmount.ok ? parsedAmount.amount : null;
  // Rekening divalidasi modul bersama UI: bank daftar tetap
  // (bank_code baru atau bank_name lama yang dikenal), nomor digit
  // saja dengan panjang wajar per bank, nama pemilik wajib.
  const bankAccount = validatePayoutBankAccount({
    bank:
      typeof body?.bank_code === "string" && body.bank_code.trim()
        ? body.bank_code
        : body?.bank_name,
    accountNumber: body?.account_number,
    accountHolder: body?.account_holder,
  });
  if (!parsedAmount.ok) {
    return fail(
      serverErr(
        lang,
        isAmountFormatError(parsedAmount)
          ? "srv.driver.amount_format_invalid"
          : "srv.driver.payout_amount_invalid",
      ),
      400,
      "INVALID_AMOUNT",
      { min: PAYOUT_MIN, reason: parsedAmount.code },
    );
  }
  if (!bankAccount.ok) {
    const messageKey =
      bankAccount.code === "BANK_NOT_SUPPORTED"
        ? "srv.driver.payout_bank_unsupported"
        : bankAccount.code === "ACCOUNT_NUMBER_INVALID"
          ? "srv.driver.payout_account_invalid"
          : bankAccount.code === "ACCOUNT_HOLDER_INVALID"
            ? "srv.driver.payout_holder_invalid"
            : "srv.driver.payout_bank_required";
    return fail(serverErr(lang, messageKey), 400, bankAccount.code, {
      field: bankAccount.field,
      ...(bankAccount.min_length != null
        ? {
            min_length: bankAccount.min_length,
            max_length: bankAccount.max_length,
          }
        : {}),
    });
  }
  try {
    const result = await withTransaction(async (client) => {
      // Kunci saldo driver yang sama dengan accept/potongan Tunai/
      // PAID: cek aktif + saldo efektif + insert tidak balapan
      // dengan request lain maupun perubahan saldo.
      await lockDriverBalance(client, driverId);
      // Kelayakan status dibaca di dalam transaksi yang sama:
      // PENDING belum bisa mengajukan; SUSPENDED/REJECTED boleh
      // mengajukan saldo sisa (cair hanya sesudah admin PAID).
      const driverRes = await client.query(
        "SELECT status FROM tinulung_drivers WHERE id = $1 LIMIT 1",
        [driverId],
      );
      const driverStatus = driverRes.rows[0]?.status ?? null;
      if (!driverCanRequestPayout(driverStatus)) {
        return { notEligible: true, driverStatus };
      }
      const snap = await driverBalanceSnapshot(client, driverId);
      const tripReserve = await driverActiveTripReserve(client, driverId);
      const decision = validatePayoutRequest({
        amount,
        wallet: snap.wallet,
        payoutReserve: snap.payout_reserve + tripReserve,
        hasActiveRequest: snap.active_payout_count > 0,
      });
      if (!decision.ok) return { decision, snap };
      const { rows } = await client.query(
        `INSERT INTO tinulung_driver_payouts
           (driver_id, amount, bank_name, account_number, account_holder)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          driverId,
          amount,
          bankAccount.bank_name,
          bankAccount.account_number,
          bankAccount.account_holder,
        ],
      );
      return { decision, snap, payout: rows[0], driverStatus };
    });
    if (result.notEligible) {
      return fail(
        serverErr(lang, "srv.driver.payout_not_eligible"),
        403,
        "PAYOUT_NOT_ELIGIBLE",
        { driver_status: result.driverStatus },
      );
    }
    if (!result.decision.ok) {
      if (result.decision.code === "HAS_ACTIVE_REQUEST") {
        return fail(
          serverErr(lang, "srv.driver.payout_has_active"),
          409,
          "HAS_ACTIVE_REQUEST",
          {
            payout_reserve: result.snap.payout_reserve,
            effective_wallet: result.snap.effective_wallet,
          },
        );
      }
      return fail(
        serverErr(lang, "srv.driver.payout_insufficient"),
        409,
        "INSUFFICIENT",
        {
          required: amount,
          wallet: result.snap.wallet,
          payout_reserve: result.snap.payout_reserve,
          effective_wallet: result.snap.effective_wallet,
          shortfall: result.decision.shortfall,
        },
      );
    }
    return ok(
      {
        payout: serializePayout(result.payout),
        balance_payable: result.snap.wallet,
        wallet: result.snap.wallet,
        bonus: result.snap.bonus,
        // Reserve kini = jumlah permintaan yang baru dibuat.
        payout_reserve: result.decision.payout_reserve,
        effective_wallet: result.decision.effective_wallet,
        withdrawable: result.decision.withdrawable,
        driver_status: result.driverStatus,
      },
      201,
    );
  } catch (err) {
    // Unique index parsial satu REQUESTED aktif (migrasi 047):
    // request bersamaan yang kalah balapan di luar kunci advisory.
    if (err?.code === "23505") {
      return fail(
        serverErr(lang, "srv.driver.payout_has_active"),
        409,
        "HAS_ACTIVE_REQUEST",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
