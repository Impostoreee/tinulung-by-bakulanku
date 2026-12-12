// GET /api/tinulung/merchants/me/payouts — pencairan otomatis +
// statement harian warung milik akun merchant yang sedang masuk
// (sesi MERCHANT, Batch E). Query opsional:
//   ?merchant_id= satu outlet (tanpa itu outlet pertama/utama sesi)
//   ?date=YYYY-MM-DD tanggal statement (bawaan kemarin Asia/Jakarta;
//     tidak boleh masa depan)
//   ?limit=&offset= halaman riwayat pencairan (bawaan 50/0, maks
//     100) — respons membawa payouts_pagination {limit, offset,
//     total, has_more} supaya batas 50 tidak senyap.
// KHUSUS OWNER (Batch F): MANAGER/STAFF outlet itu ditolak 403,
// outlet tanpa akses 404. Tanpa merchant_id dipakai outlet pertama
// MILIK sesi. SUSPENDED tetap boleh melihat (pencairannya tetap
// jalan). Nomor rekening hanya
// tampil tersamar (account_number_masked), tidak pernah penuh.
//
// Respons (getMerchantPayoutSummary):
// { merchant_id, balance, pending_total, available_balance,
//   eligible_amount, held_below_minimum, payout_minimum: 10000,
//   bank_complete, bank_name, account_holder,
//   account_number_masked,
//   next_payout: { period_end, eligible_amount, ready, reason },
//   payouts: [masked, terbaru dulu],
//   statement: { merchant_id, period_start_date, period_end_date,
//     orders: [...], totals: {...}, payout } }
// Pencairan berjalan otomatis H+1 pukul 09.00 WIB — tidak ada aksi
// tarik saldo dari merchant di sini.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { listAccessibleMerchants } from "../../../../../lib/tinulung-merchant-access.js";
import {
  getMerchantPayoutSummary,
  isValidDateStr,
  jakartaToday,
  jakartaYesterday,
  MERCHANT_PAYOUT_MINIMUM,
} from "../../../../../lib/tinulung-merchant-payouts.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const merchantIdParam = params.get("merchant_id");
  const dateParam = params.get("date");
  const today = jakartaToday();
  const date = dateParam || jakartaYesterday();
  if (!isValidDateStr(date) || date > today) {
    return fail(
      "Tanggal statement tidak valid atau masih masa depan.",
      400,
      "INVALID_DATE",
    );
  }
  try {
    const accessible = await listAccessibleMerchants(auth.user);
    const owned = accessible.filter((m) => m.access_role === "OWNER");
    const merchant = merchantIdParam
      ? owned.find((m) => m.id === merchantIdParam)
      : owned[0];
    if (!merchant && accessible.length > 0 && (merchantIdParam
      ? accessible.some((m) => m.id === merchantIdParam)
      : owned.length === 0)) {
      return fail(serverErr(lang, "srv.merchant.role_forbidden"), 403, "MERCHANT_ROLE_FORBIDDEN");
    }
    if (merchantIdParam && !merchant) {
      return fail(serverErr(lang, "srv.merchant.not_found"), 404, "NOT_FOUND");
    }
    if (!merchant) {
      // Akun merchant belum punya outlet: bentuk sama, semua nol.
      const periodEnd = jakartaYesterday();
      return ok({
        merchant_id: null,
        balance: 0,
        pending_total: 0,
        available_balance: 0,
        eligible_amount: 0,
        held_below_minimum: 0,
        payout_minimum: MERCHANT_PAYOUT_MINIMUM,
        bank_complete: false,
        bank_name: null,
        account_holder: null,
        account_number_masked: null,
        next_payout: {
          period_end: periodEnd,
          eligible_amount: 0,
          ready: false,
          reason: "NONE",
        },
        payouts: [],
        payouts_pagination: { limit: 50, offset: 0, total: 0, has_more: false },
        statement: {
          merchant_id: null,
          date,
          period_start_date: date,
          period_end_date: date,
          orders: [],
          totals: {
            orders: 0,
            food_total: 0,
            commission_amount: 0,
            net_total: 0,
            cash_net: 0,
            credited_net: 0,
            payout_amount: 0,
            held_amount: 0,
          },
          payout: null,
        },
      });
    }
    const summary = await getMerchantPayoutSummary({ query }, merchant, {
      date,
      payoutsLimit: parseInt(params.get("limit") || "", 10) || 50,
      payoutsOffset: parseInt(params.get("offset") || "", 10) || 0,
    });
    return ok(summary);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
