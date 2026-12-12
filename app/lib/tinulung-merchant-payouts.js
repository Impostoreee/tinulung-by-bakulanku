// Pencairan otomatis merchant T-Food H+1 (Batch E, 11 Des 2026).
//
// Keputusan Andrea: merchant TIDAK meminta penarikan. Cron harian
// 09.00 WIB (/api/tinulung/cron/merchant-payouts) membuat payout
// PENDING untuk periode s.d. kemarin (Asia/Jakarta) bila saldo bersih
// yang belum terjadwal >= Rp10.000 (kumulatif — di bawah minimum
// ditahan dan ikut periode berikutnya). Admin mentransfer manual ke
// rekening snapshot, lalu menandai PAID; ledger
// MERCHANT_PAYABLE:<merchant_id> baru didebit saat PAID. FAILED =
// transfer gagal (alasan wajib), tanpa debit, jumlah tersedia lagi.
//
// Sumber hak: kredit ledger MERCHANT_PAYABLE:<merchant_id> ref_type
// PAYMENT (order Saldo COMPLETED, Batch D). Tunai tidak pernah
// dikredit (driver menalangi bersih di warung) dan QRIS belum
// terkredit, jadi keduanya otomatis tidak masuk eligible.
//
// Anti-dobel berlapis (cron dua kali / bersamaan tidak dobel):
//   1. generateMerchantPayouts WAJIB dipanggil dalam transaksi
//      (withTransaction); baris merchant dikunci FOR UPDATE sebelum
//      hitung + insert, jadi generate bersamaan terserialisasi.
//   2. amount = eligible s.d. cutoff - SUM payout PENDING/PAID
//      merchant (SEMUA periode), jadi uang yang sudah terjadwal
//      tidak pernah dibuatkan payout kedua.
//   3. Unique index parsial (merchant_id, period_end_date) WHERE
//      status IN ('PENDING','PAID') (migrasi 038) + INSERT ...
//      ON CONFLICT ... DO NOTHING sebagai jaring terakhir; baris
//      FAILED di luar indeks sehingga boleh dibuat ulang.
// Review PAID juga idempoten: debit ledger memakai idempotency_key
// merchant-payout:<id>:paid dan klik PAID ulang pada payout PAID
// menjawab sukses already_paid tanpa debit kedua.
//
// Semua fungsi menerima `client` pg-like ({ query(text, params) })
// supaya bisa diuji lokal dengan fake client
// (scripts/test-merchant-payouts.mjs) tanpa DB produksi. Route
// membungkus generate/review dengan withTransaction; fungsi baca
// boleh diberi { query } dari tinulung-db.
import { insertLedger, ledgerBalance } from "./tinulung-helpers.js";
import { maskAccountNumber } from "./tinulung-merchant.js";
import { orderMerchantMoney } from "./tinulung-merchant-money.js";

export const MERCHANT_PAYOUT_MINIMUM = 10000;
export const MERCHANT_PAYOUT_STATUSES = ["PENDING", "PAID", "FAILED"];
// Status merchant yang boleh dicairkan. SUSPENDED tetap dicairkan
// (hak bersihnya tidak hangus); PENDING/REJECTED dilewati.
export const MERCHANT_PAYOUT_ELIGIBLE_STATUSES = ["APPROVED", "SUSPENDED"];

const JAKARTA_OFFSET_MS = 7 * 3600 * 1000; // Asia/Jakarta = UTC+7, tanpa DST.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- tanggal Asia/Jakarta ----------

// Tanggal hari ini Asia/Jakarta ("YYYY-MM-DD") dari instant `now`.
export function jakartaToday(now = new Date()) {
  return new Date(now.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(dateStr, days) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Periode bawaan pencairan: kemarin Asia/Jakarta (H+1).
export function jakartaYesterday(now = new Date()) {
  return addDays(jakartaToday(now), -1);
}

export function isValidDateStr(value) {
  if (!DATE_RE.test(String(value ?? ""))) return false;
  const [y, m, d] = String(value).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

// Cutoff eligible eksklusif untuk period_end: awal hari period_end+1
// Asia/Jakarta sebagai instant ISO UTC. Kredit ledger dengan
// created_at < cutoff masuk periode ini; kredit tepat tengah malam
// Jakarta masuk periode berikutnya.
export function cutoffForPeriodEnd(periodEnd) {
  const [y, m, d] = String(periodEnd).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1) - JAKARTA_OFFSET_MS).toISOString();
}

// Tanggal Asia/Jakarta dari timestamp (Date/string ISO) atau null.
export function jakartaDateOf(ts) {
  if (!ts) return null;
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 10);
}

// Normalisasi kolom date Postgres: pg mengembalikan Date tengah malam
// lokal, fake client/CAST AS text mengembalikan "YYYY-MM-DD".
function dateStrOrNull(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  const s = String(value).slice(0, 10);
  return DATE_RE.test(s) ? s : null;
}

function isoOrNull(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  return String(value);
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// Rekening lengkap = bank + nomor + nama pemilik terisi. Nomor hanya
// digit (spasi/strip dibuang seperti validasi pendaftaran merchant),
// minimal 5 digit.
export function merchantBankComplete(merchant) {
  if (!merchant) return false;
  const bank = String(merchant.bank_name ?? "").trim();
  const holder = String(merchant.account_holder ?? "").trim();
  const digits = String(merchant.account_number ?? "").replace(/\D/g, "");
  return bank.length > 0 && holder.length > 0 && digits.length >= 5;
}

export function merchantPayableAccount(merchantId) {
  return `MERCHANT_PAYABLE:${merchantId}`;
}

function payoutError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

// ---------- serialisasi ----------

// Bentuk payout untuk merchant (masked) dan admin (full account).
// Nomor rekening penuh HANYA ada bila admin=true — kuncinya tidak ada
// sama sekali untuk merchant, bukan null. merchant_name/
// merchant_status hanya terisi bila query join merchant (admin).
export function serializeMerchantPayout(row, { admin = false } = {}) {
  if (!row) return null;
  const out = {
    id: row.id,
    merchant_id: row.merchant_id,
    merchant_name: row.merchant_name ?? row.nama ?? null,
    merchant_status: row.merchant_status ?? null,
    period_start_date: dateStrOrNull(row.period_start_date),
    period_end_date: dateStrOrNull(row.period_end_date),
    amount: num(row.amount),
    status: row.status ?? null,
    source: row.source ?? null,
    bank_name: row.bank_name ?? null,
    account_holder: row.account_holder ?? null,
    account_number_masked: maskAccountNumber(row.account_number),
    admin_note: row.admin_note ?? null,
    failure_reason: row.failure_reason ?? null,
    created_at: isoOrNull(row.created_at),
    paid_at: isoOrNull(row.paid_at),
    reviewed_at: isoOrNull(row.reviewed_at),
  };
  if (admin) {
    out.account_number = row.account_number ?? null;
    out.paid_by = row.paid_by ?? null;
    out.reviewed_by = row.reviewed_by ?? null;
  }
  return out;
}

export function serializeMerchantPayoutAdmin(row) {
  return serializeMerchantPayout(row, { admin: true });
}

export function serializeMerchantPayoutForMerchant(row) {
  return serializeMerchantPayout(row, { admin: false });
}

// ---------- hitungan eligible ----------

// Eligible + terjadwal satu merchant s.d. periodEnd:
//   eligible_amount   = SUM(credit-debit) ledger MERCHANT_PAYABLE
//                       ref_type PAYMENT, created_at < cutoff
//                       (awal periodEnd+1 Jakarta).
//   scheduled_amount  = SUM amount payout PENDING/PAID semua periode.
//   available_amount  = eligible - scheduled (yang belum terjadwal;
//                       bisa negatif sesaat bila ada koreksi ledger,
//                       pemanggil memperlakukannya sebagai 0 untuk
//                       keputusan buat/tidak).
//   last_period_end   = period_end payout PENDING/PAID terakhir yang
//                       <= periodEnd (dasar period_start berikutnya).
//   first_credit_at   = kredit PAYMENT paling awal s.d. cutoff
//                       (dasar period_start payout pertama).
export async function merchantPayoutEligibility(client, merchantId, periodEnd) {
  const cutoff = cutoffForPeriodEnd(periodEnd);
  const eligibleRes = await client.query(
    `/*mp:eligible*/ SELECT
       COALESCE(SUM(credit - debit), 0)::bigint AS eligible_amount,
       MIN(created_at) FILTER (WHERE credit > 0) AS first_credit_at
     FROM tinulung_ledger_entries
     WHERE account = $1 AND ref_type = 'PAYMENT' AND created_at < $2`,
    [merchantPayableAccount(merchantId), cutoff],
  );
  const scheduledRes = await client.query(
    `/*mp:scheduled*/ SELECT
       COALESCE(SUM(amount), 0)::bigint AS scheduled_amount,
       CAST(MAX(period_end_date) FILTER (WHERE period_end_date <= $2::date) AS text)
         AS last_period_end
     FROM tinulung_merchant_payouts
     WHERE merchant_id = $1 AND status IN ('PENDING', 'PAID')`,
    [merchantId, periodEnd],
  );
  const eligibleAmount = num(eligibleRes.rows[0]?.eligible_amount);
  const scheduledAmount = num(scheduledRes.rows[0]?.scheduled_amount);
  return {
    period_end_date: periodEnd,
    cutoff,
    eligible_amount: eligibleAmount,
    scheduled_amount: scheduledAmount,
    available_amount: eligibleAmount - scheduledAmount,
    last_period_end: dateStrOrNull(scheduledRes.rows[0]?.last_period_end),
    first_credit_at: eligibleRes.rows[0]?.first_credit_at ?? null,
  };
}

// period_start untuk payout/statement yang berakhir periodEnd: hari
// sesudah period_end payout PENDING/PAID terakhir (statement mencakup
// saldo tertahan kumulatif), atau tanggal kredit eligible paling
// awal, atau periodEnd sendiri. Tidak pernah melewati periodEnd.
export function periodStartFor(eligibility, periodEnd) {
  let start = null;
  if (eligibility?.last_period_end) {
    start = addDays(eligibility.last_period_end, 1);
  } else if (eligibility?.first_credit_at) {
    start = jakartaDateOf(eligibility.first_credit_at);
  }
  if (!start || start > periodEnd) start = periodEnd;
  return start;
}

// ---------- generate ----------

// Buat payout PENDING untuk semua merchant yang berhak s.d.
// periodEnd (bawaan kemarin Jakarta). WAJIB dalam transaksi.
// Mengembalikan ringkasan aman (tanpa nomor rekening penuh):
//   { period_end_date, source, created: [payout masked + nama],
//     created_count, created_total,
//     skipped: [{ merchant_id, merchant_name, merchant_status,
//                 reason, available_amount }],
//     skipped_count, missing_bank: [...] }
// reason skipped: MERCHANT_STATUS | MISSING_BANK | BELOW_MINIMUM |
// ALREADY_SCHEDULED. Merchant tanpa saldo tersedia (available <= 0)
// tidak dilaporkan sebagai skipped.
export async function generateMerchantPayouts(
  client,
  { periodEnd = jakartaYesterday(), source = "CRON" } = {},
) {
  if (!isValidDateStr(periodEnd)) {
    throw payoutError("INVALID_DATE", "Tanggal periode tidak valid.");
  }
  const src = source === "MANUAL" ? "MANUAL" : "CRON";
  const { rows: merchants } = await client.query(
    `/*mp:merchants*/ SELECT id, nama, status, bank_name, account_number,
            account_holder
       FROM tinulung_food_merchants
      ORDER BY created_at ASC, id ASC`,
  );
  const created = [];
  const skipped = [];
  const missingBank = [];
  for (const listed of merchants) {
    // Kunci baris merchant + baca ulang di dalam kunci: status dan
    // rekening yang dipakai adalah yang terbaru, dan generate lain
    // untuk merchant ini menunggu sampai transaksi ini selesai.
    const lockRes = await client.query(
      `/*mp:lock-merchant*/ SELECT id, nama, status, bank_name,
              account_number, account_holder
         FROM tinulung_food_merchants
        WHERE id = $1 FOR UPDATE`,
      [listed.id],
    );
    const merchant = lockRes.rows[0];
    if (!merchant) continue; // terhapus di tengah jalan
    const eligibility = await merchantPayoutEligibility(
      client,
      merchant.id,
      periodEnd,
    );
    const available = eligibility.available_amount;
    const skip = (reason) =>
      skipped.push({
        merchant_id: merchant.id,
        merchant_name: merchant.nama ?? null,
        merchant_status: merchant.status ?? null,
        reason,
        available_amount: Math.max(0, available),
      });
    if (available <= 0) continue;
    if (!MERCHANT_PAYOUT_ELIGIBLE_STATUSES.includes(merchant.status)) {
      skip("MERCHANT_STATUS");
      continue;
    }
    if (available < MERCHANT_PAYOUT_MINIMUM) {
      skip("BELOW_MINIMUM");
      continue;
    }
    if (!merchantBankComplete(merchant)) {
      skip("MISSING_BANK");
      missingBank.push({
        merchant_id: merchant.id,
        merchant_name: merchant.nama ?? null,
        merchant_status: merchant.status ?? null,
        eligible_amount: available,
        bank_name: merchant.bank_name ?? null,
        account_holder: merchant.account_holder ?? null,
        account_number_masked: maskAccountNumber(merchant.account_number),
      });
      continue;
    }
    const periodStart = periodStartFor(eligibility, periodEnd);
    const insertRes = await client.query(
      `/*mp:insert-payout*/ INSERT INTO tinulung_merchant_payouts
         (merchant_id, period_start_date, period_end_date, amount,
          status, bank_name, account_number, account_holder, source)
       VALUES ($1, $2::date, $3::date, $4, 'PENDING', $5, $6, $7, $8)
       ON CONFLICT (merchant_id, period_end_date)
         WHERE status IN ('PENDING', 'PAID')
         DO NOTHING
       RETURNING *`,
      [
        merchant.id,
        periodStart,
        periodEnd,
        available,
        String(merchant.bank_name).trim(),
        String(merchant.account_number).trim(),
        String(merchant.account_holder).trim(),
        src,
      ],
    );
    const row = insertRes.rows[0];
    if (!row) {
      // Sudah ada payout PENDING/PAID untuk periode ini (mis. kredit
      // telat masuk sesudah payout periode ini dibuat). Sisa
      // available tidak hilang: eligible periode berikutnya tetap
      // menghitungnya karena scheduled hanya mengurangi amount yang
      // sudah terjadwal.
      skip("ALREADY_SCHEDULED");
      continue;
    }
    created.push(
      serializeMerchantPayoutForMerchant({
        ...row,
        merchant_name: merchant.nama ?? null,
        merchant_status: merchant.status ?? null,
      }),
    );
  }
  return {
    period_end_date: periodEnd,
    source: src,
    created,
    created_count: created.length,
    created_total: created.reduce((s, p) => s + p.amount, 0),
    skipped,
    skipped_count: skipped.length,
    missing_bank: missingBank,
    missing_bank_count: missingBank.length,
  };
}

// Merchant APPROVED/SUSPENDED dengan available >= minimum s.d.
// periodEnd tetapi rekening tidak lengkap (untuk daftar admin).
// Detail rekening di sini untuk admin saja.
export async function listMissingBankMerchants(client, periodEnd) {
  const { rows } = await client.query(
    `/*mp:missing-bank-candidates*/ SELECT id, nama, status, bank_name,
            account_number, account_holder
       FROM tinulung_food_merchants
      WHERE status IN ('APPROVED', 'SUSPENDED')
      ORDER BY created_at ASC, id ASC`,
  );
  const out = [];
  for (const merchant of rows) {
    if (merchantBankComplete(merchant)) continue;
    const eligibility = await merchantPayoutEligibility(
      client,
      merchant.id,
      periodEnd,
    );
    if (eligibility.available_amount < MERCHANT_PAYOUT_MINIMUM) continue;
    out.push({
      merchant_id: merchant.id,
      merchant_name: merchant.nama ?? null,
      merchant_status: merchant.status ?? null,
      eligible_amount: eligibility.available_amount,
      bank_name: merchant.bank_name ?? null,
      account_number: merchant.account_number ?? null,
      account_number_masked: maskAccountNumber(merchant.account_number),
      account_holder: merchant.account_holder ?? null,
    });
  }
  return out;
}

// ---------- review admin (PAID / FAILED) ----------

// Tandai payout PAID (transfer manual sudah dilakukan) atau FAILED
// (transfer gagal). WAJIB dalam transaksi.
//   PAID: cek saldo ledger cukup, debit MERCHANT_PAYABLE ref_type
//     PAYOUT idempotency merchant-payout:<id>:paid (sekali saja),
//     catat paid_at/paid_by/reviewed_*. Klik ulang pada payout PAID
//     = sukses idempoten { already_paid: true } tanpa debit lagi.
//   FAILED: alasan wajib min. 3 karakter, tanpa debit, jumlah
//     tersedia lagi untuk generate berikutnya. Klik ulang pada
//     payout FAILED = sukses idempoten { already_failed: true }
//     (alasan lama dipertahankan, note baru diabaikan).
//   Transisi silang PAID<->FAILED = error PAYOUT_CONFLICT (409).
// Error berkode: PAYOUT_NOT_FOUND, INVALID_ACTION, REASON_REQUIRED,
// PAYOUT_CONFLICT, INSUFFICIENT_BALANCE.
export async function reviewMerchantPayout(
  client,
  { payoutId, action, note = "", adminId = null } = {},
) {
  const act = String(action ?? "").toUpperCase();
  if (!["PAID", "FAILED"].includes(act)) {
    throw payoutError("INVALID_ACTION", "Aksi review tidak valid.");
  }
  const cleanNote = String(note ?? "").trim().slice(0, 500);
  const lockRes = await client.query(
    `/*mp:lock-payout*/ SELECT * FROM tinulung_merchant_payouts
      WHERE id = $1 FOR UPDATE`,
    [payoutId],
  );
  const payout = lockRes.rows[0];
  if (!payout) throw payoutError("PAYOUT_NOT_FOUND", "Pencairan tidak ditemukan.");
  // Kunci merchant juga (urutan payout -> merchant; generate hanya
  // mengunci merchant dan tidak pernah baris payout, jadi tidak ada
  // siklus deadlock) supaya cek saldo + debit tidak balapan dengan
  // generate payout baru untuk merchant yang sama.
  await client.query(
    `/*mp:lock-merchant*/ SELECT id FROM tinulung_food_merchants
      WHERE id = $1 FOR UPDATE`,
    [payout.merchant_id],
  );
  const account = merchantPayableAccount(payout.merchant_id);
  if (payout.status === "PAID" && act === "PAID") {
    return {
      payout,
      already_paid: true,
      already_failed: false,
      balance: await ledgerBalance(client, account),
    };
  }
  if (payout.status === "FAILED" && act === "FAILED") {
    return {
      payout,
      already_paid: false,
      already_failed: true,
      balance: await ledgerBalance(client, account),
    };
  }
  if (payout.status !== "PENDING") {
    throw payoutError(
      "PAYOUT_CONFLICT",
      payout.status === "PAID"
        ? "Pencairan ini sudah dibayar dan tidak bisa ditandai gagal."
        : "Pencairan ini sudah ditandai gagal; buat pencairan baru lewat generate.",
    );
  }
  if (act === "FAILED") {
    if (cleanNote.length < 3) {
      throw payoutError(
        "REASON_REQUIRED",
        "Alasan kegagalan transfer wajib diisi (min. 3 karakter).",
      );
    }
    const updated = await client.query(
      `/*mp:review-failed*/ UPDATE tinulung_merchant_payouts
          SET status = 'FAILED', failure_reason = $2, admin_note = $2,
              reviewed_at = now(), reviewed_by = $3
        WHERE id = $1 RETURNING *`,
      [payout.id, cleanNote, adminId],
    );
    return {
      payout: updated.rows[0],
      already_paid: false,
      already_failed: false,
      balance: await ledgerBalance(client, account),
    };
  }
  // PAID dari PENDING.
  const amount = num(payout.amount);
  const idempotencyKey = `merchant-payout:${payout.id}:paid`;
  const existing = await client.query(
    `/*mp:existing-debit*/ SELECT id FROM tinulung_ledger_entries
      WHERE idempotency_key = $1 LIMIT 1`,
    [idempotencyKey],
  );
  if (existing.rows.length === 0) {
    const balance = await ledgerBalance(client, account);
    if (balance < amount) {
      throw payoutError(
        "INSUFFICIENT_BALANCE",
        "Saldo merchant tidak cukup untuk pencairan ini.",
      );
    }
    await insertLedger(client, {
      account,
      ref_type: "PAYOUT",
      ref_id: payout.id,
      debit: amount,
      idempotency_key: idempotencyKey,
      description: `Pencairan merchant ${payout.id} periode ${dateStrOrNull(payout.period_start_date)} s.d. ${dateStrOrNull(payout.period_end_date)}`,
    });
  }
  const updated = await client.query(
    `/*mp:review-paid*/ UPDATE tinulung_merchant_payouts
        SET status = 'PAID', paid_at = now(), paid_by = $2,
            reviewed_at = now(), reviewed_by = $2,
            admin_note = COALESCE(NULLIF($3, ''), admin_note)
      WHERE id = $1 RETURNING *`,
    [payout.id, adminId, cleanNote],
  );
  return {
    payout: updated.rows[0],
    already_paid: false,
    already_failed: false,
    balance: await ledgerBalance(client, account),
  };
}

// ---------- statement ----------

// Payout terkait satu periode: PENDING/PAID didahulukan, selain itu
// FAILED terbaru. null bila belum pernah dibuat.
export async function getPayoutForPeriod(client, merchantId, periodEnd) {
  const { rows } = await client.query(
    `/*mp:payout-for-period*/ SELECT * FROM tinulung_merchant_payouts
      WHERE merchant_id = $1 AND period_end_date = $2::date
      ORDER BY CASE status WHEN 'PENDING' THEN 0 WHEN 'PAID' THEN 1 ELSE 2 END,
               created_at DESC
      LIMIT 1`,
    [merchantId, periodEnd],
  );
  return rows[0] ?? null;
}

// Payout terkait tanggal statement (bug sisa B): tanggal pilihan
// bisa jatuh DI TENGAH periode payout PENDING/PAID (mis. saldo
// tertahan beberapa hari lalu cair sebagai satu periode). Payout
// yang mencakup tanggal itu (period_start <= tanggal <=
// period_end) adalah payout terkaitnya — bukan hanya yang berakhir
// persis di tanggal itu — supaya kredit tanggal tersebut tidak
// tampil "tertahan" padahal sudah terjadwal/sudah cair. Tanpa
// payout pencakup, jatuh ke aturan lama getPayoutForPeriod
// (termasuk FAILED yang berakhir di tanggal itu untuk ditampilkan).
// Ini murni pilihan tampilan/hitungan baca; aturan generate/review
// payout dan ledger tidak berubah.
export async function getPayoutCoveringDate(client, merchantId, date) {
  const { rows } = await client.query(
    `/*mp:payout-covering-date*/ SELECT * FROM tinulung_merchant_payouts
      WHERE merchant_id = $1
        AND ((status IN ('PENDING', 'PAID')
              AND period_start_date <= $2::date
              AND period_end_date >= $2::date)
             OR period_end_date = $2::date)
      ORDER BY CASE
                 WHEN status IN ('PENDING', 'PAID')
                      AND period_start_date <= $2::date
                      AND period_end_date >= $2::date THEN 0
                 WHEN status = 'PENDING' THEN 1
                 WHEN status = 'PAID' THEN 2
                 ELSE 3
               END,
               period_end_date DESC, created_at DESC
      LIMIT 1`,
    [merchantId, date],
  );
  return rows[0] ?? null;
}

// Hitungan tertahan statement (murni, bisa diuji tanpa DB):
// payout_amount hanya dari payout terkait PENDING/PAID (FAILED =
// belum cair, jumlahnya tetap tertahan); held tidak pernah negatif
// (kredit statement s.d. tanggal pilihan bisa lebih kecil dari
// amount payout pencakup yang mencakup hari sesudahnya juga).
export function statementPayoutHeld(creditedNet, payout) {
  const payoutAmount =
    payout && ["PENDING", "PAID"].includes(payout.status)
      ? num(payout.amount)
      : 0;
  return {
    payout_amount: payoutAmount,
    held_amount: Math.max(0, num(creditedNet) - payoutAmount),
  };
}

function isCashMethod(paymentMethod) {
  return ["tunai", "cash"].includes(String(paymentMethod ?? "").trim().toLowerCase());
}

// Statement harian/periode merchant: order COMPLETED merchant dalam
// rentang period_start..period_end (tanggal Asia/Jakarta). Tanggal
// efektif order: Tunai = updated_at (selesai), non-Tunai = tanggal
// kredit ledger PAYMENT bila ada (Saldo), selain itu updated_at
// (QRIS belum terkredit tampil credited_amount 0 dan tidak masuk
// eligible/payout). Tunai ditampilkan terpisah (cash_net) dan tidak
// masuk payout_amount/held_amount.
//   totals.payout_amount = amount payout terkait PENDING/PAID (0 bila
//     belum ada / FAILED). Payout terkait = payout yang mencakup
//     tanggal pilihan (bug sisa B), jadi tanggal di tengah periode
//     PAID menampilkan jumlah cair periode itu, bukan 0.
//   totals.held_amount   = credited_net statement yang belum
//     terjadwal (di bawah minimum / rekening belum lengkap / belum
//     digenerate / FAILED), tidak pernah negatif.
// period_start mengikuti payout terkait bila ada (order ditampilkan
// period_start..tanggal pilihan); bila tidak, sama seperti generate
// (hari sesudah payout terakhir / kredit pertama).
export async function buildMerchantStatement(
  client,
  { merchantId, periodEnd, admin = false } = {},
) {
  if (!isValidDateStr(periodEnd)) {
    throw payoutError("INVALID_DATE", "Tanggal statement tidak valid.");
  }
  const payout = await getPayoutCoveringDate(client, merchantId, periodEnd);
  let periodStart;
  if (payout) {
    periodStart = dateStrOrNull(payout.period_start_date) || periodEnd;
  } else {
    const eligibility = await merchantPayoutEligibility(
      client,
      merchantId,
      periodEnd,
    );
    periodStart = periodStartFor(eligibility, periodEnd);
  }
  const { rows } = await client.query(
    `/*mp:statement-orders*/ SELECT o.id, o.payment_method,
            o.merchant_food_total, o.merchant_commission_percent,
            o.merchant_commission_amount, o.merchant_net_amount,
            o.merchant_promo_id, o.merchant_discount_amount,
            o.merchant_food_total_before_discount,
            o.fare_snapshot, o.created_at, o.updated_at,
            COALESCE(led.credited_amount, 0)::bigint AS credited_amount,
            led.credited_at,
            CASE
              WHEN lower(COALESCE(o.payment_method, '')) IN ('tunai', 'cash')
                THEN o.updated_at
              ELSE COALESCE(led.credited_at, o.updated_at)
            END AS completed_at
       FROM tinulung_orders o
       LEFT JOIN (
         SELECT ref_id,
                SUM(credit - debit) AS credited_amount,
                MIN(created_at) FILTER (WHERE credit > 0) AS credited_at
           FROM tinulung_ledger_entries
          WHERE account = $1 AND ref_type = 'PAYMENT'
          GROUP BY ref_id
       ) led ON led.ref_id = o.id::text
      WHERE o.merchant_id = $2
        AND o.status = 'COMPLETED'
        AND ((CASE
               WHEN lower(COALESCE(o.payment_method, '')) IN ('tunai', 'cash')
                 THEN o.updated_at
               ELSE COALESCE(led.credited_at, o.updated_at)
             END) AT TIME ZONE 'Asia/Jakarta')::date
            BETWEEN $3::date AND $4::date
      ORDER BY completed_at ASC, o.id ASC`,
    [merchantPayableAccount(merchantId), merchantId, periodStart, periodEnd],
  );
  const orders = rows.map((row) => {
    const money = orderMerchantMoney({ ...row, merchant_id: merchantId });
    const cash = isCashMethod(row.payment_method);
    return {
      order_id: row.id,
      // food_total = dibayar pelanggan sesudah diskon warung (dasar
      // komisi); sebelum diskon + diskonnya untuk statement fase 3.
      food_total: money ? money.foodTotal : 0,
      food_total_before_discount: money ? money.foodTotalBeforeDiscount : 0,
      discount_amount: money ? money.discountAmount : 0,
      merchant_promo_id: money ? money.promoId : null,
      commission_percent: money ? money.commissionPercent : null,
      commission_amount: money ? money.commissionAmount : 0,
      net_amount: money ? money.netAmount : 0,
      payment_method: row.payment_method ?? null,
      credited_amount: cash ? 0 : num(row.credited_amount),
      is_cash: cash,
      completed_at: isoOrNull(row.completed_at ?? row.updated_at),
    };
  });
  const totals = {
    orders: orders.length,
    food_total: orders.reduce((s, o) => s + o.food_total, 0),
    food_total_before_discount: orders.reduce(
      (s, o) => s + o.food_total_before_discount, 0,
    ),
    discount_amount: orders.reduce((s, o) => s + o.discount_amount, 0),
    commission_amount: orders.reduce((s, o) => s + o.commission_amount, 0),
    net_total: orders.reduce((s, o) => s + o.net_amount, 0),
    cash_net: orders
      .filter((o) => o.is_cash)
      .reduce((s, o) => s + o.net_amount, 0),
    credited_net: orders.reduce((s, o) => s + o.credited_amount, 0),
    payout_amount: 0,
    held_amount: 0,
  };
  Object.assign(totals, statementPayoutHeld(totals.credited_net, payout));
  return {
    merchant_id: merchantId,
    date: periodEnd,
    period_start_date: periodStart,
    period_end_date: periodEnd,
    orders,
    totals,
    payout: payout ? serializeMerchantPayout(payout, { admin }) : null,
  };
}

// ---------- ringkasan merchant (portal) ----------

// Ringkasan pencairan satu outlet untuk portal merchant + statement
// tanggal `date` (bawaan kemarin Jakarta). `merchant` = baris
// tinulung_food_merchants milik sesi (anti-IDOR di route).
//   balance           = saldo ledger MERCHANT_PAYABLE saat ini.
//   pending_total     = SUM payout PENDING (sudah terjadwal, belum
//                       ditransfer; saldo belum berkurang).
//   available_balance = balance - pending_total.
//   eligible_amount   = available s.d. kemarin yang belum terjadwal
//                       (dasar payout berikutnya), min. 0.
//   held_below_minimum= eligible_amount bila 0 < eligible < minimum,
//                       selain itu 0.
//   next_payout.reason: READY | BELOW_MINIMUM | MISSING_BANK |
//     MERCHANT_STATUS | NONE (tidak ada saldo eligible).
export async function getMerchantPayoutSummary(
  client,
  merchant,
  {
    date = jakartaYesterday(),
    now = new Date(),
    // Halaman riwayat pencairan saja (bukan aturan uang/payout):
    // bawaan 50 seperti sebelumnya, maks 100 per halaman.
    payoutsLimit = 50,
    payoutsOffset = 0,
  } = {},
) {
  const pageLimit = Math.min(
    100,
    Math.max(1, Math.trunc(Number(payoutsLimit)) || 50),
  );
  const pageOffset = Math.min(
    10000,
    Math.max(0, Math.trunc(Number(payoutsOffset)) || 0),
  );
  const periodEnd = jakartaYesterday(now);
  const account = merchantPayableAccount(merchant.id);
  const balance = await ledgerBalance(client, account);
  const pendingRes = await client.query(
    `/*mp:pending-total*/ SELECT COALESCE(SUM(amount), 0)::bigint AS pending_total
       FROM tinulung_merchant_payouts
      WHERE merchant_id = $1 AND status = 'PENDING'`,
    [merchant.id],
  );
  const pendingTotal = num(pendingRes.rows[0]?.pending_total);
  const eligibility = await merchantPayoutEligibility(
    client,
    merchant.id,
    periodEnd,
  );
  const eligibleAmount = Math.max(0, eligibility.available_amount);
  const bankComplete = merchantBankComplete(merchant);
  const statusEligible = MERCHANT_PAYOUT_ELIGIBLE_STATUSES.includes(
    merchant.status,
  );
  let reason;
  if (eligibleAmount <= 0) reason = "NONE";
  else if (!statusEligible) reason = "MERCHANT_STATUS";
  else if (!bankComplete) reason = "MISSING_BANK";
  else if (eligibleAmount < MERCHANT_PAYOUT_MINIMUM) reason = "BELOW_MINIMUM";
  else reason = "READY";
  const payoutsRes = await client.query(
    `/*mp:merchant-payouts*/ SELECT * FROM tinulung_merchant_payouts
      WHERE merchant_id = $1
      ORDER BY period_end_date DESC, created_at DESC, id DESC
      LIMIT $2 OFFSET $3`,
    [merchant.id, pageLimit, pageOffset],
  );
  const payoutsCountRes = await client.query(
    `/*mp:merchant-payouts-count*/ SELECT COUNT(*)::bigint AS total
       FROM tinulung_merchant_payouts
      WHERE merchant_id = $1`,
    [merchant.id],
  );
  const payoutsTotal = num(payoutsCountRes.rows[0]?.total);
  const statement = await buildMerchantStatement(client, {
    merchantId: merchant.id,
    periodEnd: date,
    admin: false,
  });
  return {
    merchant_id: merchant.id,
    balance,
    pending_total: pendingTotal,
    available_balance: balance - pendingTotal,
    eligible_amount: eligibleAmount,
    held_below_minimum:
      eligibleAmount > 0 && eligibleAmount < MERCHANT_PAYOUT_MINIMUM
        ? eligibleAmount
        : 0,
    payout_minimum: MERCHANT_PAYOUT_MINIMUM,
    bank_complete: bankComplete,
    bank_name: merchant.bank_name ?? null,
    account_holder: merchant.account_holder ?? null,
    account_number_masked: maskAccountNumber(merchant.account_number),
    next_payout: {
      period_end: periodEnd,
      eligible_amount: eligibleAmount,
      ready: reason === "READY",
      reason,
    },
    payouts: payoutsRes.rows.map(serializeMerchantPayoutForMerchant),
    payouts_pagination: {
      limit: pageLimit,
      offset: pageOffset,
      total: payoutsTotal,
      has_more: pageOffset + payoutsRes.rows.length < payoutsTotal,
    },
    statement,
  };
}

// ---------- admin ----------

export async function getMerchantPayoutById(client, payoutId) {
  const { rows } = await client.query(
    `/*mp:payout-by-id*/ SELECT p.*, m.nama AS merchant_name,
            m.status AS merchant_status
       FROM tinulung_merchant_payouts p
       JOIN tinulung_food_merchants m ON m.id = p.merchant_id
      WHERE p.id = $1 LIMIT 1`,
    [payoutId],
  );
  return rows[0] ?? null;
}

// Daftar payout admin (full account) + ringkasan semua status +
// merchant rekening belum lengkap yang seharusnya sudah dicairkan
// s.d. kemarin.
export async function listAdminMerchantPayouts(
  client,
  { status = "PENDING", now = new Date() } = {},
) {
  const periodEnd = jakartaYesterday(now);
  const where = status === "ALL" ? "" : "WHERE p.status = $1";
  const values = status === "ALL" ? [] : [status];
  const rowsRes = await client.query(
    `/*mp:admin-list*/ SELECT p.*, m.nama AS merchant_name,
            m.status AS merchant_status
       FROM tinulung_merchant_payouts p
       JOIN tinulung_food_merchants m ON m.id = p.merchant_id
       ${where}
      ORDER BY p.period_end_date DESC, p.created_at DESC
      LIMIT 200`,
    values,
  );
  const summaryRes = await client.query(
    `/*mp:admin-summary*/ SELECT status, COUNT(*)::int AS count,
            COALESCE(SUM(amount), 0)::bigint AS total
       FROM tinulung_merchant_payouts
      GROUP BY status`,
  );
  const summary = {
    pending_count: 0,
    pending_total: 0,
    paid_count: 0,
    paid_total: 0,
    failed_count: 0,
    failed_total: 0,
  };
  for (const row of summaryRes.rows) {
    const key = String(row.status || "").toLowerCase();
    if (["pending", "paid", "failed"].includes(key)) {
      summary[`${key}_count`] = num(row.count);
      summary[`${key}_total`] = num(row.total);
    }
  }
  const missingBank = await listMissingBankMerchants(client, periodEnd);
  return {
    payouts: rowsRes.rows.map(serializeMerchantPayoutAdmin),
    summary,
    missing_bank: missingBank,
    period_end: periodEnd,
  };
}
