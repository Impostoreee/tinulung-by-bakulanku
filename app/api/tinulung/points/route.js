// GET /api/tinulung/points — saldo + riwayat poin pelanggan sendiri.
//      (SUM points tinulung_point_entries; 20 entri terbaru, terbaru dulu.)
//      ?customer_id= hanya untuk admin (pola GET /wallet) — pelanggan
//      lain tidak bisa mengintip poin orang lain.
//      Bila tabel poin (migrasi 013) belum ada -> 503 POINTS_NOT_AVAILABLE
//      ("Sistem poin belum tersedia."), bukan crash.
//
// Rekonsiliasi andal (inspeksi 22): sebelum saldo dibaca, order
// COMPLETED pelanggan ini yang belum punya entri poin
// (idempotency_key points:order:<id>) diberi poinnya di sini —
// jalur selesai order bersifat best-effort (SAVEPOINT) supaya trip
// tidak gagal hanya karena poin, dan kegagalan catat saat itu
// TIDAK hilang diam-diam: pembacaan poin berikutnya (Beranda/
// Dompet/Profil memanggil endpoint ini) mencatatnya, idempoten
// per order sehingga tidak pernah dobel. Aturan poin tidak berubah
// (awardOrderPoints: 1/Rp1.000, T-Food ongkir+jasa saja); filter
// SQL dasar >= Rp1.000 hanya supaya order 0-poin tidak memenuhi
// antrean rekonsiliasi tiap pembacaan.
import {
  ok,
  fail,
  pointsBalance,
  awardOrderPoints,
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
import { query, withTransaction } from "../../../lib/tinulung-db.js";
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
    await reconcileOrderPoints(customerId);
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

// Catat poin order COMPLETED yang terlewat saat transisi selesai
// (maks 50 order tertua per pembacaan; sisanya menyusul di
// pembacaan berikutnya). Tiap order transaksi sendiri: satu order
// gagal tidak menghalangi yang lain, dan kegagalannya dicatat log
// untuk dicoba lagi pada pembacaan berikutnya — bukan hilang.
async function reconcileOrderPoints(customerId) {
  const { rows } = await query(
    `SELECT o.id, o.customer_id, o.total_fare, o.fare_snapshot
       FROM tinulung_orders o
      WHERE o.customer_id = $1
        AND o.status = 'COMPLETED'
        AND COALESCE(o.total_fare, 0)
            - CASE
                WHEN o.fare_snapshot -> 'food_order' ->> 'total'
                     ~ '^-?[0-9]+(\.[0-9]+)?$'
                THEN (o.fare_snapshot -> 'food_order' ->> 'total')::numeric
                ELSE 0
              END >= 1000
        AND NOT EXISTS (
              SELECT 1 FROM tinulung_point_entries p
               WHERE p.idempotency_key = 'points:order:' || o.id::text
            )
      ORDER BY o.created_at ASC
      LIMIT 50`,
    [customerId],
  );
  for (const order of rows) {
    try {
      await withTransaction((client) => awardOrderPoints(client, order));
    } catch (err) {
      console.error("[tinulung] rekonsiliasi poin order gagal", order.id, err.message);
    }
  }
}
