// POST /api/tinulung/ratings — beri rating pasca-perjalanan.
// GET  /api/tinulung/ratings?driver_id= — rating driver (rata-rata + jumlah,
//      TANPA nama/identitas reviewer).
// Aturan: hanya order COMPLETED; satu reviewer satu rating per order;
// tidak boleh menilai diri sendiri; stars 1–5; tags + comment + tip opsional.
// Rating driver di tabel drivers dihitung ulang dari tabel ratings.
import {
  ok,
  fail,
  readJson,
  pagination,
  pageMeta,
  dbErrorResponse,
} from "../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../lib/i18n/server";
import { serverErr } from "../../../lib/i18n/server-errors";
import { requireCustomerOrDriver, getCustomer, getDriver } from "../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../lib/tinulung-db.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireCustomerOrDriver(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const orderId = body.order_id;
  const stars = Number(body.stars);
  if (!orderId) return fail(serverErr(lang, "srv.order.id_required"), 400, "INVALID_BODY");
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return fail(serverErr(lang, "srv.rating.stars_invalid"), 400, "INVALID_STARS");
  }
  const tags = Array.isArray(body.tags) ? body.tags.map(String).slice(0, 10) : [];
  const comment = body.comment ? String(body.comment).slice(0, 1000) : null;
  const tip = body.tip != null ? Math.max(0, Math.round(Number(body.tip))) : 0;
  if (body.tip != null && !Number.isFinite(Number(body.tip))) {
    return fail(serverErr(lang, "srv.rating.tip_invalid"), 400, "INVALID_TIP");
  }

  const reviewer = auth.customer
    ? { id: auth.customer.id, role: "CUSTOMER" }
    : { id: auth.driver.id, role: "DRIVER" };
  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        "SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE",
        [orderId],
      );
      const order = rows[0];
      if (!order) return { error: fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND") };
      if (order.status !== "COMPLETED") {
        return { error: fail(serverErr(lang, "srv.rating.only_completed"), 409, "INVALID_STATUS") };
      }
      let revieweeId;
      if (reviewer.role === "CUSTOMER") {
        if (order.customer_id !== reviewer.id) {
          return { error: fail(serverErr(lang, "srv.rating.only_owner"), 403, "FORBIDDEN") };
        }
        revieweeId = order.driver_id;
      } else {
        if (order.driver_id !== reviewer.id) {
          return { error: fail(serverErr(lang, "srv.rating.only_driver"), 403, "FORBIDDEN") };
        }
        revieweeId = order.customer_id;
      }
      if (!revieweeId) return { error: fail(serverErr(lang, "srv.rating.no_reviewee"), 409, "NO_REVIEWEE") };
      if (revieweeId === reviewer.id) {
        return { error: fail(serverErr(lang, "srv.rating.self"), 400, "SELF_RATING") };
      }
      const dup = await client.query(
        "SELECT id FROM tinulung_ratings WHERE order_id = $1 AND reviewer_id = $2 LIMIT 1",
        [orderId, reviewer.id],
      );
      if (dup.rows.length > 0) {
        return { error: fail(serverErr(lang, "srv.rating.duplicate"), 409, "DUPLICATE_RATING") };
      }
      const { rows: inserted } = await client.query(
        `INSERT INTO tinulung_ratings
           (order_id, reviewer_id, reviewer_role, reviewee_id, stars, tags, comment, tip)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING *`,
        [orderId, reviewer.id, reviewer.role, revieweeId, stars, tags, comment, tip],
      );
      // Agregasi rating driver (hanya bila yang dinilai adalah driver).
      if (reviewer.role === "CUSTOMER") {
        await client.query(
          `UPDATE tinulung_drivers d
              SET rating_avg = sub.avg, rating_count = sub.cnt
             FROM (
               SELECT AVG(stars)::numeric(3,2) AS avg, COUNT(*)::int AS cnt
                 FROM tinulung_ratings WHERE reviewee_id = $1
             ) sub
            WHERE d.id = $1`,
          [revieweeId],
        );
      }
      return { data: { rating: inserted[0] } };
    });
    if (result.error) return result.error;
    return ok(result.data, 201);
  } catch (err) {
    if (err.code === "23505") return fail(serverErr(lang, "srv.rating.duplicate"), 409, "DUPLICATE_RATING");
    return dbErrorResponse(err, lang);
  }
}

export async function GET(request) {
  const lang = await getServerLang();
  const params = new URL(request.url).searchParams;
  const driverId = params.get("driver_id");
  const orderId = params.get("order_id");
  if (!driverId && !orderId) {
    return fail(serverErr(lang, "srv.rating.params_required"), 400, "INVALID_BODY");
  }
  const { page, limit, offset } = pagination(params);
  try {
    if (driverId) {
      const agg = await query(
        `SELECT COALESCE(AVG(stars), 0)::numeric(3,2) AS rating_avg,
                COUNT(*)::int AS rating_count
           FROM tinulung_ratings WHERE reviewee_id = $1`,
        [driverId],
      );
      const { rows } = await query(
        `SELECT stars, tags, comment, tip, created_at
           FROM tinulung_ratings
          WHERE reviewee_id = $1
          ORDER BY created_at DESC
          LIMIT $2 OFFSET $3`,
        [driverId, limit, offset],
      );
      // TANPA nama/identitas reviewer.
      return ok({
        driver_id: driverId,
        rating_avg: Number(agg.rows[0]?.rating_avg ?? 0),
        rating_count: agg.rows[0]?.rating_count ?? 0,
        ratings: rows,
        pagination: pageMeta(page, limit, agg.rows[0]?.rating_count ?? 0),
      });
    }
    // Riwayat rating satu order — hanya pihak order itu.
    const auth = await requireCustomerOrDriver(request);
    if (auth.error) return auth.error;
    const { rows: orders } = await query("SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1", [orderId]);
    const order = orders[0];
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    const customer = await getCustomer(request);
    const driver = await getDriver(request);
    const allowed =
      (customer && order.customer_id === customer.id) ||
      (driver && order.driver_id === driver.id);
    if (!allowed) return fail(serverErr(lang, "srv.rating.forbidden_view"), 403, "FORBIDDEN");
    const { rows } = await query(
      `SELECT reviewer_role, stars, tags, comment, tip, created_at
         FROM tinulung_ratings WHERE order_id = $1 ORDER BY created_at ASC`,
      [orderId],
    );
    return ok({ order_id: orderId, ratings: rows });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
