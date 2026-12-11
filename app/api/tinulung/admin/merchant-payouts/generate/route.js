// POST /api/tinulung/admin/merchant-payouts/generate — admin only
// (Batch E). Generate payout manual dengan logika yang sama persis
// seperti cron harian (source MANUAL), mis. cron 04.00 WIB terlewat
// atau sesudah payout FAILED perlu dibuat ulang. Body opsional
// { date: "YYYY-MM-DD" } = period_end; bawaan kemarin Asia/Jakarta
// dan TIDAK boleh lebih dari kemarin (saldo hari ini belum final —
// pencairan selalu H+1). Anti-dobel sama seperti cron: transaksi +
// kunci baris merchant + amount = eligible - PENDING/PAID + unique
// parsial migrasi 038, jadi generate berulang tidak membuat dobel.
// Respons ringkasan sama seperti cron (tanpa nomor rekening penuh);
// daftar full account lewat GET admin/merchant-payouts.
import {
  ok,
  fail,
  readJson,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  generateMerchantPayouts,
  isValidDateStr,
  jakartaYesterday,
} from "../../../../../lib/tinulung-merchant-payouts.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const yesterday = jakartaYesterday();
  const date =
    body?.date == null || body.date === "" ? yesterday : String(body.date);
  if (!isValidDateStr(date)) {
    return fail("Tanggal periode tidak valid (format YYYY-MM-DD).", 400, "INVALID_DATE");
  }
  if (date > yesterday) {
    return fail(
      "Tanggal periode tidak boleh lebih dari kemarin (pencairan H+1).",
      400,
      "INVALID_DATE",
    );
  }
  try {
    const summary = await withTransaction((client) =>
      generateMerchantPayouts(client, { periodEnd: date, source: "MANUAL" }),
    );
    return ok(summary);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
