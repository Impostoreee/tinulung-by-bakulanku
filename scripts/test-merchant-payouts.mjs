// Uji lokal pencairan otomatis merchant H+1 (Batch E) — tanpa DB.
// Jalankan: node scripts/test-merchant-payouts.mjs
// Fake client meniru query inti app/lib/tinulung-merchant-payouts.js
// (penanda /*mp:...*/ di SQL) + insertLedger/ledgerBalance dari
// tinulung-helpers.js, termasuk unique parsial anti-dobel migrasi
// 038 (satu PENDING/PAID per merchant+period_end; FAILED boleh
// dibuat ulang) dan ON CONFLICT idempotency_key ledger.
// DATABASE_URL sengaja dikosongkan: tidak ada koneksi DB sungguhan.
delete process.env.DATABASE_URL;

const {
  MERCHANT_PAYOUT_MINIMUM,
  generateMerchantPayouts,
  reviewMerchantPayout,
  buildMerchantStatement,
  getMerchantPayoutSummary,
  listAdminMerchantPayouts,
  serializeMerchantPayoutAdmin,
  serializeMerchantPayoutForMerchant,
  jakartaYesterday,
  cutoffForPeriodEnd,
  statementPayoutHeld,
} = await import("../app/lib/tinulung-merchant-payouts.js");
const { validateMerchantUpdate } = await import(
  "../app/lib/tinulung-merchant.js"
);

let gagal = 0;
function cek(nama, aktual, harap) {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log(
    `${ok ? "OK  " : "GAGAL"} ${nama}: ${JSON.stringify(aktual)}${ok ? "" : ` != ${JSON.stringify(harap)}`}`,
  );
  if (!ok) gagal += 1;
}
async function cekError(nama, fn, code) {
  try {
    await fn();
    cek(nama, "tidak error", code);
  } catch (err) {
    cek(nama, err.code, code);
  }
}

// ---------- fake DB ----------
let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

function jakartaDate(iso) {
  return new Date(new Date(iso).getTime() + 7 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);
}

function fakeDb() {
  const db = { merchants: [], ledger: [], payouts: [], orders: [] };
  const client = {
    db,
    seedMerchant(over = {}) {
      const m = {
        id: uid(),
        nama: "Warung Uji",
        status: "APPROVED",
        bank_name: "BCA",
        account_number: "123456789",
        account_holder: "Pemilik Warung",
        created_at: "2026-12-01T00:00:00.000Z",
        ...over,
      };
      db.merchants.push(m);
      return m;
    },
    // Kredit bersih order Saldo COMPLETED (Batch D).
    seedCredit(merchantId, amount, createdAt, orderId = uid()) {
      db.ledger.push({
        id: uid(),
        account: `MERCHANT_PAYABLE:${merchantId}`,
        entry_type: "PAYMENT",
        ref_type: "PAYMENT",
        ref_id: orderId,
        debit: 0,
        credit: amount,
        idempotency_key: `settle:${orderId}:merchant`,
        created_at: createdAt,
      });
      return orderId;
    },
    seedOrder(merchantId, over = {}) {
      const o = {
        id: uid(),
        merchant_id: merchantId,
        status: "COMPLETED",
        payment_method: "Saldo",
        merchant_food_total: 50000,
        merchant_commission_percent: 10,
        merchant_commission_amount: 5000,
        merchant_net_amount: 45000,
        fare_snapshot: null,
        created_at: "2026-12-10T04:00:00.000Z",
        updated_at: "2026-12-10T05:00:00.000Z",
        ...over,
      };
      db.orders.push(o);
      return o;
    },
    balance(merchantId) {
      return db.ledger
        .filter((e) => e.account === `MERCHANT_PAYABLE:${merchantId}`)
        .reduce((s, e) => s + e.credit - e.debit, 0);
    },
    async query(text, params = []) {
      const marker = (text.match(/\/\*mp:([a-z-]+)\*\//) || [])[1];
      if (text.includes("INSERT INTO tinulung_ledger_entries")) {
        const [account, entry_type, ref_type, ref_id, debit, credit, key, description] =
          params;
        if (key && db.ledger.some((e) => e.idempotency_key === key)) {
          return { rows: [], rowCount: 0 }; // ON CONFLICT DO NOTHING
        }
        const row = {
          id: uid(), account, entry_type, ref_type, ref_id, debit, credit,
          idempotency_key: key, description,
          created_at: new Date().toISOString(),
        };
        db.ledger.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (text.includes("AS balance FROM tinulung_ledger_entries")) {
        const balance = db.ledger
          .filter((e) => e.account === params[0])
          .reduce((s, e) => s + e.credit - e.debit, 0);
        return { rows: [{ balance }], rowCount: 1 };
      }
      switch (marker) {
        case "merchants":
          return { rows: [...db.merchants], rowCount: db.merchants.length };
        case "missing-bank-candidates":
          return {
            rows: db.merchants.filter((m) =>
              ["APPROVED", "SUSPENDED"].includes(m.status),
            ),
          };
        case "lock-merchant": {
          const m = db.merchants.find((x) => x.id === params[0]);
          return { rows: m ? [{ ...m }] : [], rowCount: m ? 1 : 0 };
        }
        case "eligible": {
          const [account, cutoff] = params;
          const rows = db.ledger.filter(
            (e) =>
              e.account === account &&
              e.ref_type === "PAYMENT" &&
              e.created_at < cutoff,
          );
          const credits = rows.filter((e) => e.credit > 0);
          return {
            rows: [
              {
                eligible_amount: rows.reduce((s, e) => s + e.credit - e.debit, 0),
                first_credit_at: credits.length
                  ? credits.map((e) => e.created_at).sort()[0]
                  : null,
              },
            ],
          };
        }
        case "scheduled": {
          const [merchantId, periodEnd] = params;
          const rows = db.payouts.filter(
            (p) =>
              p.merchant_id === merchantId &&
              ["PENDING", "PAID"].includes(p.status),
          );
          const ends = rows
            .map((p) => p.period_end_date)
            .filter((d) => d <= periodEnd)
            .sort();
          return {
            rows: [
              {
                scheduled_amount: rows.reduce((s, p) => s + p.amount, 0),
                last_period_end: ends.length ? ends[ends.length - 1] : null,
              },
            ],
          };
        }
        case "insert-payout": {
          const [merchant_id, period_start_date, period_end_date, amount, , bank_name, account_number, account_holder, source] =
            [params[0], params[1], params[2], params[3], null, params[4], params[5], params[6], params[7]];
          const conflict = db.payouts.some(
            (p) =>
              p.merchant_id === merchant_id &&
              p.period_end_date === period_end_date &&
              ["PENDING", "PAID"].includes(p.status),
          );
          if (conflict) return { rows: [], rowCount: 0 }; // ON CONFLICT DO NOTHING
          const row = {
            id: uid(), merchant_id, period_start_date, period_end_date,
            amount, status: "PENDING", bank_name, account_number,
            account_holder, source, admin_note: null, failure_reason: null,
            created_at: new Date().toISOString(), paid_at: null,
            paid_by: null, reviewed_at: null, reviewed_by: null,
          };
          db.payouts.push(row);
          return { rows: [{ ...row }], rowCount: 1 };
        }
        case "lock-payout": {
          const p = db.payouts.find((x) => x.id === params[0]);
          return { rows: p ? [{ ...p }] : [], rowCount: p ? 1 : 0 };
        }
        case "existing-debit": {
          const found = db.ledger.some((e) => e.idempotency_key === params[0]);
          return { rows: found ? [{ id: "ada" }] : [], rowCount: found ? 1 : 0 };
        }
        case "review-paid": {
          const p = db.payouts.find((x) => x.id === params[0]);
          p.status = "PAID";
          p.paid_at = new Date().toISOString();
          p.paid_by = params[1];
          p.reviewed_at = p.paid_at;
          p.reviewed_by = params[1];
          if (params[2]) p.admin_note = params[2];
          return { rows: [{ ...p }], rowCount: 1 };
        }
        case "review-failed": {
          const p = db.payouts.find((x) => x.id === params[0]);
          p.status = "FAILED";
          p.failure_reason = params[1];
          p.admin_note = params[1];
          p.reviewed_at = new Date().toISOString();
          p.reviewed_by = params[2];
          return { rows: [{ ...p }], rowCount: 1 };
        }
        case "payout-for-period": {
          const rank = { PENDING: 0, PAID: 1, FAILED: 2 };
          const rows = db.payouts
            .filter(
              (p) => p.merchant_id === params[0] && p.period_end_date === params[1],
            )
            .sort(
              (a, b) =>
                rank[a.status] - rank[b.status] ||
                String(b.created_at).localeCompare(String(a.created_at)),
            );
          return { rows: rows.length ? [{ ...rows[0] }] : [] };
        }
        case "payout-covering-date": {
          const [merchantId, date] = params;
          const covering = (x) =>
            ["PENDING", "PAID"].includes(x.status) &&
            x.period_start_date <= date &&
            x.period_end_date >= date;
          const rank = (x) =>
            covering(x) ? 0 : x.status === "PENDING" ? 1 : x.status === "PAID" ? 2 : 3;
          const rows = db.payouts
            .filter(
              (x) =>
                x.merchant_id === merchantId &&
                (covering(x) || x.period_end_date === date),
            )
            .sort(
              (a, b) =>
                rank(a) - rank(b) ||
                b.period_end_date.localeCompare(a.period_end_date) ||
                String(b.created_at).localeCompare(String(a.created_at)),
            );
          return { rows: rows.length ? [{ ...rows[0] }] : [] };
        }
        case "statement-orders": {
          const [account, merchantId, start, end] = params;
          const rows = [];
          for (const o of db.orders) {
            if (o.merchant_id !== merchantId || o.status !== "COMPLETED") continue;
            const led = db.ledger.filter(
              (e) =>
                e.account === account &&
                e.ref_type === "PAYMENT" &&
                e.ref_id === o.id,
            );
            const credited = led.reduce((s, e) => s + e.credit - e.debit, 0);
            const creditTimes = led
              .filter((e) => e.credit > 0)
              .map((e) => e.created_at)
              .sort();
            const cash = ["tunai", "cash"].includes(
              String(o.payment_method || "").toLowerCase(),
            );
            const completedAt = cash
              ? o.updated_at
              : creditTimes[0] || o.updated_at;
            const d = jakartaDate(completedAt);
            if (d < start || d > end) continue;
            rows.push({
              ...o,
              credited_amount: credited,
              credited_at: creditTimes[0] || null,
              completed_at: completedAt,
            });
          }
          rows.sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
          return { rows };
        }
        case "pending-total": {
          const total = db.payouts
            .filter((p) => p.merchant_id === params[0] && p.status === "PENDING")
            .reduce((s, p) => s + p.amount, 0);
          return { rows: [{ pending_total: total }] };
        }
        case "merchant-payouts": {
          const limit = params[1] ?? 50;
          const offset = params[2] ?? 0;
          return {
            rows: db.payouts
              .filter((p) => p.merchant_id === params[0])
              .sort((a, b) => b.period_end_date.localeCompare(a.period_end_date))
              .slice(offset, offset + limit)
              .map((p) => ({ ...p })),
          };
        }
        case "merchant-payouts-count":
          return {
            rows: [
              {
                total: db.payouts.filter((p) => p.merchant_id === params[0])
                  .length,
              },
            ],
          };
        case "admin-list": {
          const status = params[0];
          return {
            rows: db.payouts
              .filter((p) => !status || p.status === status)
              .map((p) => ({
                ...p,
                merchant_name: db.merchants.find((m) => m.id === p.merchant_id)?.nama,
                merchant_status: db.merchants.find((m) => m.id === p.merchant_id)?.status,
              })),
          };
        }
        case "admin-summary": {
          const byStatus = {};
          for (const p of db.payouts) {
            byStatus[p.status] = byStatus[p.status] || { status: p.status, count: 0, total: 0 };
            byStatus[p.status].count += 1;
            byStatus[p.status].total += p.amount;
          }
          return { rows: Object.values(byStatus) };
        }
        case "payout-by-id": {
          const p = db.payouts.find((x) => x.id === params[0]);
          if (!p) return { rows: [] };
          const m = db.merchants.find((x) => x.id === p.merchant_id);
          return {
            rows: [{ ...p, merchant_name: m?.nama, merchant_status: m?.status }],
          };
        }
        default:
          throw new Error(`query tak dikenal di fake client: ${text.slice(0, 100)}`);
      }
    },
  };
  return client;
}

const ADMIN = uid();
// 11 Des 2026 09.00 WIB -> kemarin = 10 Des 2026.
const NOW = new Date("2026-12-11T02:00:00.000Z");
cek("minimum payout", MERCHANT_PAYOUT_MINIMUM, 10000);
cek("kemarin Jakarta", jakartaYesterday(NOW), "2026-12-10");
cek("cutoff period_end 2026-12-10", cutoffForPeriodEnd("2026-12-10"), "2026-12-10T17:00:00.000Z");

// ---------- 1. 45.000 kemarin -> 1 payout; generate ulang tetap 1 ----------
{
  const c = fakeDb();
  const m = c.seedMerchant();
  c.seedCredit(m.id, 45000, "2026-12-10T05:00:00.000Z"); // 12.00 WIB 10 Des
  const first = await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  cek("45rb: created_count", first.created_count, 1);
  cek("45rb: amount", first.created[0].amount, 45000);
  cek("45rb: status", first.created[0].status, "PENDING");
  cek("45rb: period", [first.created[0].period_start_date, first.created[0].period_end_date], ["2026-12-10", "2026-12-10"]);
  cek("45rb: rekening masked di ringkasan cron", first.created[0].account_number_masked, "****6789");
  cek("45rb: tidak ada account_number penuh", "account_number" in first.created[0], false);
  const second = await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  cek("generate ulang: created_count", second.created_count, 0);
  cek("generate ulang: total payout tetap", c.db.payouts.length, 1);
  const summary = await getMerchantPayoutSummary(c, m, { now: NOW });
  cek("summary balance (belum berkurang)", summary.balance, 45000);
  cek("summary pending_total", summary.pending_total, 45000);
  cek("summary available_balance", summary.available_balance, 0);
  cek("summary eligible_amount", summary.eligible_amount, 0);
  cek("summary next_payout reason", summary.next_payout.reason, "NONE");
}

// ---------- 2. 8.000 ditahan; +5.000 hari berikut -> 13.000 ----------
{
  const c = fakeDb();
  const m = c.seedMerchant();
  c.seedCredit(m.id, 8000, "2026-12-09T05:00:00.000Z");
  const day1 = await generateMerchantPayouts(c, { periodEnd: "2026-12-09" });
  cek("8rb: created_count", day1.created_count, 0);
  cek("8rb: skipped reason", day1.skipped.map((s) => s.reason), ["BELOW_MINIMUM"]);
  const summary1 = await getMerchantPayoutSummary(c, m, {
    now: new Date("2026-12-10T02:00:00.000Z"),
  });
  cek("8rb: held_below_minimum", summary1.held_below_minimum, 8000);
  cek("8rb: next_payout", [summary1.next_payout.ready, summary1.next_payout.reason], [false, "BELOW_MINIMUM"]);
  c.seedCredit(m.id, 5000, "2026-12-10T05:00:00.000Z");
  const day2 = await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  cek("8rb+5rb: created_count", day2.created_count, 1);
  cek("8rb+5rb: amount kumulatif", day2.created[0].amount, 13000);
  cek("8rb+5rb: period mencakup tertahan", [day2.created[0].period_start_date, day2.created[0].period_end_date], ["2026-12-09", "2026-12-10"]);
}

// ---------- 3. PAID dua kali -> debit sekali; silang FAILED konflik ----------
{
  const c = fakeDb();
  const m = c.seedMerchant();
  c.seedCredit(m.id, 45000, "2026-12-10T05:00:00.000Z");
  await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  const payout = c.db.payouts[0];
  const paid = await reviewMerchantPayout(c, {
    payoutId: payout.id, action: "PAID", note: "Transfer BCA", adminId: ADMIN,
  });
  cek("PAID: status", paid.payout.status, "PAID");
  cek("PAID: paid_by", paid.payout.paid_by, ADMIN);
  cek("PAID: saldo berkurang", [paid.balance, c.balance(m.id)], [0, 0]);
  const again = await reviewMerchantPayout(c, {
    payoutId: payout.id, action: "PAID", adminId: ADMIN,
  });
  cek("PAID ulang: already_paid", again.already_paid, true);
  cek(
    "PAID ulang: debit PAYOUT tetap sekali",
    c.db.ledger.filter((e) => e.ref_type === "PAYOUT").length,
    1,
  );
  cek(
    "PAID: idempotency key",
    c.db.ledger.find((e) => e.ref_type === "PAYOUT").idempotency_key,
    `merchant-payout:${payout.id}:paid`,
  );
  await cekError(
    "PAID -> FAILED konflik",
    () => reviewMerchantPayout(c, { payoutId: payout.id, action: "FAILED", note: "salah", adminId: ADMIN }),
    "PAYOUT_CONFLICT",
  );
  // Hari berikut: kredit baru 20rb -> payout baru hanya 20rb (PAID lama tidak dobel).
  c.seedCredit(m.id, 20000, "2026-12-11T05:00:00.000Z");
  const next = await generateMerchantPayouts(c, { periodEnd: "2026-12-11" });
  cek("periode berikut: amount hanya kredit baru", next.created.map((p) => p.amount), [20000]);
  cek("periode berikut: period_start", next.created[0].period_start_date, "2026-12-11");
}

// ---------- 4. FAILED -> tersedia lagi + generate ulang ----------
{
  const c = fakeDb();
  const m = c.seedMerchant();
  c.seedCredit(m.id, 45000, "2026-12-10T05:00:00.000Z");
  await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  const payout = c.db.payouts[0];
  await cekError(
    "FAILED tanpa alasan ditolak",
    () => reviewMerchantPayout(c, { payoutId: payout.id, action: "FAILED", note: "x", adminId: ADMIN }),
    "REASON_REQUIRED",
  );
  const failed = await reviewMerchantPayout(c, {
    payoutId: payout.id, action: "FAILED", note: "Rekening tujuan salah", adminId: ADMIN,
  });
  cek("FAILED: status + alasan", [failed.payout.status, failed.payout.failure_reason], ["FAILED", "Rekening tujuan salah"]);
  cek("FAILED: saldo tidak berkurang", c.balance(m.id), 45000);
  cek("FAILED: tanpa debit ledger", c.db.ledger.filter((e) => e.ref_type === "PAYOUT").length, 0);
  const again = await reviewMerchantPayout(c, {
    payoutId: payout.id, action: "FAILED", adminId: ADMIN,
  });
  cek("FAILED ulang: already_failed", again.already_failed, true);
  await cekError(
    "FAILED -> PAID konflik",
    () => reviewMerchantPayout(c, { payoutId: payout.id, action: "PAID", adminId: ADMIN }),
    "PAYOUT_CONFLICT",
  );
  const summary = await getMerchantPayoutSummary(c, m, { now: NOW });
  cek("FAILED: eligible tersedia lagi", summary.eligible_amount, 45000);
  cek("FAILED: next_payout READY", summary.next_payout.reason, "READY");
  const regen = await generateMerchantPayouts(c, {
    periodEnd: "2026-12-10", source: "MANUAL",
  });
  cek("FAILED: generate ulang membuat pengganti", regen.created_count, 1);
  cek("FAILED: amount pengganti", regen.created[0].amount, 45000);
  cek("FAILED: source MANUAL", regen.created[0].source, "MANUAL");
  cek("FAILED: total baris (gagal + pengganti)", c.db.payouts.length, 2);
}

// ---------- 5. Statement: Saldo + Tunai terpisah + QRIS belum terkredit ----------
{
  const c = fakeDb();
  const m = c.seedMerchant();
  const saldoOrder = c.seedOrder(m.id); // 50rb, komisi 5rb, bersih 45rb
  c.seedCredit(m.id, 45000, "2026-12-10T05:00:00.000Z", saldoOrder.id);
  c.seedOrder(m.id, {
    payment_method: "Tunai",
    merchant_food_total: 20000, merchant_commission_amount: 2000,
    merchant_net_amount: 18000,
    updated_at: "2026-12-10T06:00:00.000Z",
  });
  c.seedOrder(m.id, {
    payment_method: "QRIS",
    merchant_food_total: 30000, merchant_commission_amount: 3000,
    merchant_net_amount: 27000,
    updated_at: "2026-12-10T07:00:00.000Z",
  });
  const before = await buildMerchantStatement(c, {
    merchantId: m.id, periodEnd: "2026-12-10",
  });
  // Batch F Fase 2: totals statement membawa sebelum diskon +
  // diskon warung (0 untuk order tanpa promo).
  cek("statement sebelum generate: totals", before.totals, {
    orders: 3, food_total: 100000, food_total_before_discount: 100000,
    discount_amount: 0, commission_amount: 10000,
    net_total: 90000, cash_net: 18000, credited_net: 45000,
    payout_amount: 0, held_amount: 45000,
  });
  const qris = before.orders.find((o) => o.payment_method === "QRIS");
  cek("statement QRIS credited 0", [qris.credited_amount, qris.is_cash], [0, false]);
  const cash = before.orders.find((o) => o.is_cash);
  cek("statement Tunai credited 0, bersih terpisah", [cash.credited_amount, cash.net_amount], [0, 18000]);
  const gen = await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  cek("statement: payout hanya kredit Saldo", gen.created[0].amount, 45000);
  const after = await buildMerchantStatement(c, {
    merchantId: m.id, periodEnd: "2026-12-10",
  });
  cek("statement sesudah generate: payout/held", [after.totals.payout_amount, after.totals.held_amount], [45000, 0]);
  cek("statement payout terkait masked", after.payout.account_number_masked, "****6789");
  const adminStatement = await buildMerchantStatement(c, {
    merchantId: m.id, periodEnd: "2026-12-10", admin: true,
  });
  cek("statement admin payout full account", adminStatement.payout.account_number, "123456789");
}

// ---------- 6. Rekening kosong -> tidak dibuat + dilaporkan ----------
{
  const c = fakeDb();
  const m = c.seedMerchant({ bank_name: null, account_number: null, account_holder: null });
  c.seedCredit(m.id, 45000, "2026-12-10T05:00:00.000Z");
  const gen = await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  cek("rekening kosong: created_count", gen.created_count, 0);
  cek("rekening kosong: skipped", gen.skipped.map((s) => s.reason), ["MISSING_BANK"]);
  cek("rekening kosong: missing_bank", gen.missing_bank.map((x) => [x.merchant_id, x.eligible_amount]), [[m.id, 45000]]);
  const summary = await getMerchantPayoutSummary(c, m, { now: NOW });
  cek("rekening kosong: bank_complete/reason", [summary.bank_complete, summary.next_payout.reason], [false, "MISSING_BANK"]);
  const admin = await listAdminMerchantPayouts(c, { status: "PENDING", now: NOW });
  cek("admin missing_bank", admin.missing_bank.map((x) => x.merchant_id), [m.id]);
  cek("admin period_end", admin.period_end, "2026-12-10");
}

// ---------- 7. SUSPENDED dibuat; PENDING/REJECTED dilewati ----------
{
  const c = fakeDb();
  const suspended = c.seedMerchant({ nama: "Suspended", status: "SUSPENDED" });
  const pending = c.seedMerchant({ nama: "Pending", status: "PENDING" });
  const rejected = c.seedMerchant({ nama: "Rejected", status: "REJECTED" });
  for (const m of [suspended, pending, rejected]) {
    c.seedCredit(m.id, 45000, "2026-12-10T05:00:00.000Z");
  }
  const gen = await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  cek("SUSPENDED dibuat", gen.created.map((p) => p.merchant_id), [suspended.id]);
  cek(
    "PENDING/REJECTED dilewati",
    gen.skipped.map((s) => [s.merchant_status, s.reason]).sort(),
    [["PENDING", "MERCHANT_STATUS"], ["REJECTED", "MERCHANT_STATUS"]],
  );
}

// ---------- 8. Cutoff tengah malam Jakarta ----------
{
  const c = fakeDb();
  const m = c.seedMerchant();
  c.seedCredit(m.id, 20000, "2026-12-10T16:59:59.000Z"); // 23.59.59 WIB 10 Des
  c.seedCredit(m.id, 30000, "2026-12-10T17:00:00.000Z"); // 00.00 WIB 11 Des
  const gen = await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  cek("cutoff: hanya kredit sebelum tengah malam", gen.created[0].amount, 20000);
  const next = await generateMerchantPayouts(c, { periodEnd: "2026-12-11" });
  cek("cutoff: kredit tengah malam masuk periode berikut", next.created[0].amount, 30000);
}

// ---------- 9. PAID saldo tidak cukup + serializer + admin summary ----------
{
  const c = fakeDb();
  const m = c.seedMerchant();
  c.seedCredit(m.id, 45000, "2026-12-10T05:00:00.000Z");
  await generateMerchantPayouts(c, { periodEnd: "2026-12-10" });
  const payout = c.db.payouts[0];
  // Koreksi ledger manual membuat saldo di bawah amount payout.
  c.db.ledger.push({
    id: uid(), account: `MERCHANT_PAYABLE:${m.id}`, entry_type: "ADJUSTMENT",
    ref_type: "ADJUSTMENT", ref_id: null, debit: 40000, credit: 0,
    idempotency_key: "koreksi-uji", created_at: "2026-12-11T00:00:00.000Z",
  });
  await cekError(
    "PAID saldo kurang ditolak",
    () => reviewMerchantPayout(c, { payoutId: payout.id, action: "PAID", adminId: ADMIN }),
    "INSUFFICIENT_BALANCE",
  );
  cek("PAID saldo kurang: status tetap PENDING", c.db.payouts[0].status, "PENDING");
  const merchantView = serializeMerchantPayoutForMerchant(payout);
  cek("serializer merchant masked saja", ["account_number" in merchantView, merchantView.account_number_masked], [false, "****6789"]);
  const adminView = serializeMerchantPayoutAdmin(payout);
  cek("serializer admin full account", adminView.account_number, "123456789");
  const admin = await listAdminMerchantPayouts(c, { status: "ALL", now: NOW });
  cek("admin summary", admin.summary, {
    pending_count: 1, pending_total: 45000,
    paid_count: 0, paid_total: 0,
    failed_count: 0, failed_total: 0,
  });
  cek("admin list full account + nama", [admin.payouts[0].account_number, admin.payouts[0].merchant_name], ["123456789", "Warung Uji"]);
}

// ---------- 10. Statement tanggal di tengah periode PAID/PENDING/FAILED ----------
// Bug sisa B: tanggal lampau di tengah periode PAID dulu menampilkan
// held_amount seolah belum cair (payout hanya dicari yang berakhir
// persis di tanggal pilihan).
{
  cek("held murni PAID pencakup", statementPayoutHeld(8000, { status: "PAID", amount: 13000 }), { payout_amount: 13000, held_amount: 0 });
  cek("held murni FAILED tetap tertahan", statementPayoutHeld(8000, { status: "FAILED", amount: 13000 }), { payout_amount: 0, held_amount: 8000 });
  cek("held murni tanpa payout", statementPayoutHeld(8000, null), { payout_amount: 0, held_amount: 8000 });
  cek("held murni payout lebih kecil", statementPayoutHeld(20000, { status: "PENDING", amount: 13000 }), { payout_amount: 13000, held_amount: 7000 });

  const buatWarung = () => {
    const c = fakeDb();
    const m = c.seedMerchant();
    const o1 = c.seedOrder(m.id, {
      merchant_food_total: 8000, merchant_commission_percent: 0,
      merchant_commission_amount: 0, merchant_net_amount: 8000,
      created_at: "2026-12-08T04:00:00.000Z", updated_at: "2026-12-08T05:00:00.000Z",
    });
    c.seedCredit(m.id, 8000, "2026-12-08T05:00:00.000Z", o1.id);
    const o2 = c.seedOrder(m.id, {
      merchant_food_total: 5000, merchant_commission_percent: 0,
      merchant_commission_amount: 0, merchant_net_amount: 5000,
      created_at: "2026-12-09T04:00:00.000Z", updated_at: "2026-12-09T05:00:00.000Z",
    });
    c.seedCredit(m.id, 5000, "2026-12-09T05:00:00.000Z", o2.id);
    return { c, m };
  };

  // Sebelum generate: 8 Des tertahan 8rb (di bawah minimum).
  {
    const { c, m } = buatWarung();
    const st = await buildMerchantStatement(c, { merchantId: m.id, periodEnd: "2026-12-08" });
    cek("tengah periode sebelum generate: held", [st.totals.credited_net, st.totals.payout_amount, st.totals.held_amount], [8000, 0, 8000]);
  }
  // PENDING periode 8-9 Des: statement 8 Des held 0, payout 13rb.
  {
    const { c, m } = buatWarung();
    await generateMerchantPayouts(c, { periodEnd: "2026-12-09" });
    const st = await buildMerchantStatement(c, { merchantId: m.id, periodEnd: "2026-12-08" });
    cek("tengah periode PENDING: held 0", [st.period_start_date, st.totals.credited_net, st.totals.payout_amount, st.totals.held_amount], ["2026-12-08", 8000, 13000, 0]);
    cek("tengah periode PENDING: payout terkait", [st.payout.status, st.payout.period_end_date], ["PENDING", "2026-12-09"]);
  }
  // PAID periode 8-9 Des: statement 8 Des tidak lagi "tertahan".
  {
    const { c, m } = buatWarung();
    await generateMerchantPayouts(c, { periodEnd: "2026-12-09" });
    await reviewMerchantPayout(c, { payoutId: c.db.payouts[0].id, action: "PAID", adminId: ADMIN });
    const tengah = await buildMerchantStatement(c, { merchantId: m.id, periodEnd: "2026-12-08" });
    cek("tengah periode PAID: held 0", [tengah.totals.credited_net, tengah.totals.payout_amount, tengah.totals.held_amount], [8000, 13000, 0]);
    cek("tengah periode PAID: payout terkait PAID", tengah.payout.status, "PAID");
    const akhir = await buildMerchantStatement(c, { merchantId: m.id, periodEnd: "2026-12-09" });
    cek("akhir periode PAID: held 0", [akhir.totals.credited_net, akhir.totals.payout_amount, akhir.totals.held_amount], [13000, 13000, 0]);
  }
  // FAILED periode 8-9 Des: statement 8 Des tetap tertahan.
  {
    const { c, m } = buatWarung();
    await generateMerchantPayouts(c, { periodEnd: "2026-12-09" });
    await reviewMerchantPayout(c, { payoutId: c.db.payouts[0].id, action: "FAILED", note: "Rekening salah", adminId: ADMIN });
    const st = await buildMerchantStatement(c, { merchantId: m.id, periodEnd: "2026-12-08" });
    cek("tengah periode FAILED: tetap tertahan", [st.totals.payout_amount, st.totals.held_amount], [0, 8000]);
  }
}

// ---------- 11. tutup_sementara_sampai masa lalu ditolak 400 ----------
{
  const now = new Date("2026-12-12T02:00:00.000Z");
  const lampau = validateMerchantUpdate(
    { tutup_sementara_sampai: "2026-12-12T01:59:59.000Z" }, { now },
  );
  cek("tutup sementara masa lalu: 400", [lampau.error?.status, lampau.error?.key], [400, "srv.merchant.tutup_sementara_invalid"]);
  const tepat = validateMerchantUpdate(
    { tutup_sementara_sampai: now.toISOString() }, { now },
  );
  cek("tutup sementara tepat sekarang: 400", tepat.error?.status, 400);
  const depan = validateMerchantUpdate(
    { tutup_sementara_sampai: "2026-12-12T03:00:00.000Z" }, { now },
  );
  cek("tutup sementara masa depan: ok", depan.value?.tutup_sementara_sampai, "2026-12-12T03:00:00.000Z");
  const batal = validateMerchantUpdate({ tutup_sementara_sampai: null }, { now });
  cek("batal tutup sementara (null): ok", batal.value?.tutup_sementara_sampai, null);
}

console.log(gagal === 0 ? "\nSEMUA UJI LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
