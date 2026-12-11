// GET /api/tinulung/drivers/promo-status — PUBLIK (tanpa auth).
// Status promo 50 driver pertama dapat saldo bonus Rp25.000:
// { active, remaining, amount, quota }. Tanpa data pribadi apa pun —
// hanya sisa kuota dari hitungan entri ledger promo.
import { ok, dbErrorResponse, getDriverPromoStatus } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { query } from "../../../../lib/tinulung-db.js";

export async function GET() {
  const lang = await getServerLang();
  try {
    return ok(await getDriverPromoStatus(query));
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
