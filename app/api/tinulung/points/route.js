// GET /api/tinulung/points — saldo + riwayat poin pelanggan sendiri.
//      (SUM points tinulung_point_entries; 20 entri terbaru, terbaru dulu.)
//      ?customer_id= hanya untuk admin (pola GET /wallet) — pelanggan
//      lain tidak bisa mengintip poin orang lain.
//      Bila tabel poin (migrasi 013) belum ada -> 503 POINTS_NOT_AVAILABLE
//      ("Sistem poin belum tersedia."), bukan crash.
import {
  ok,
  fail,
  pointsBalance,
  serializePointEntry,
  POINTS_SIGNUP_BONUS,
  POINTS_EARN_PER_RUPIAH,
  POINTS_REDEEM_UNIT,
  POINTS_REDEEM_VALUE,
  dbErrorResponse,
} from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { requireCustomer, isAdmin } from "../../../lib/tinulung-auth.js";
import { query } from "../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../lib/tinulung-gateway.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const params = new URL(request.url).searchParams;
  const customerId = params.get("customer_id") || auth.customer.id;
  if (customerId !== auth.customer.id && !await isAdmin(request)) {
    return fail(serverErr(lang, "srv.points.forbidden"), 403, "FORBIDDEN");
  }
  try {
    const balance = await pointsBalance(query, customerId);
    const { rows } = await query(
      `SELECT id, entry_type, ref_type, ref_id, points, balance_after,
              description, created_at
         FROM tinulung_point_entries
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [customerId],
    );
    return ok({
      points_balance: balance,
      entries: rows.map(serializePointEntry),
      rules: {
        signup_bonus: POINTS_SIGNUP_BONUS,
        earn_per_rupiah: POINTS_EARN_PER_RUPIAH,
        redeem_unit_points: POINTS_REDEEM_UNIT,
        redeem_unit_rupiah: POINTS_REDEEM_VALUE,
      },
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail(serverErr(lang, "srv.points.unavailable"), 503, "POINTS_NOT_AVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}
