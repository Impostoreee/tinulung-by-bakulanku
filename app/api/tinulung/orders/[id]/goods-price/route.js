// POST /api/tinulung/orders/[id]/goods-price — driver mengisi harga
// barang sebenarnya (T-Mart/T-Shop, ITEM 6, 11 Des 2026).
//
// Hanya driver yang ditugaskan ke order ini, saat trip berjalan
// (ASSIGNED/ARRIVED/IN_TRIP). Harga disimpan di
// fare_snapshot.goods_actual — tanpa kolom baru — dan dipakai
// settleOrderPayment saat COMPLETED: selisih dari perkiraan kembali ke
// Saldo pelanggan, harga sebenarnya diteruskan penuh ke driver (tanpa
// komisi). Boleh diubah sebelum COMPLETED (koreksi salah ketik);
// setelah COMPLETED harga terkunci (settle sudah dicatat).
// Harga boleh melebihi perkiraan — server TIDAK menagih selisihnya
// otomatis (menunggu keputusan Andrea); respons menandai
// exceeds_estimate + excess supaya UI driver/pelanggan menampilkannya.
// Tidak menaikkan version order (seperti unggah foto bukti) supaya
// tombol transisi driver yang memegang version lama tidak 409.
import {
  ok,
  fail,
  readJson,
  serializeOrder,
  dbErrorResponse,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireDriver } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

const EDITABLE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

export async function POST(request, context) {
  const lang = await getServerLang();
  const auth = await requireDriver(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const actual =
    body.goods_actual != null && body.goods_actual !== ""
      ? Math.round(Number(body.goods_actual))
      : null;
  if (actual == null || !Number.isFinite(actual) || actual < 0) {
    return fail(serverErr(lang, "srv.order.goods_price_invalid"), 400, "INVALID_BODY");
  }
  try {
    const { rows } = await query("SELECT * FROM tinulung_orders WHERE id = $1 FOR UPDATE", [id]);
    const order = rows[0];
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    if (order.driver_id !== auth.driver.id) {
      return fail(serverErr(lang, "srv.order.forbidden_edit"), 403, "FORBIDDEN");
    }
    if (order.service_type !== "T-Mart" && order.service_type !== "T-Shop") {
      return fail(serverErr(lang, "srv.order.goods_price_not_shopping"), 400, "INVALID_BODY");
    }
    if (!EDITABLE_STATUSES.includes(order.status)) {
      return fail(
        serverErr(lang, "srv.order.goods_price_status", { statuses: EDITABLE_STATUSES.join(", ") }),
        409,
        "INVALID_TRANSITION",
      );
    }
    const updated = await query(
      `UPDATE tinulung_orders
          SET fare_snapshot = COALESCE(fare_snapshot, '{}'::jsonb)
                              || jsonb_build_object('goods_actual', $2::int),
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id, actual],
    );
    const estimate = Number(order.goods_estimate) || 0;
    return ok({
      order: serializeOrder(updated.rows[0]),
      goods_actual: actual,
      goods_estimate: estimate,
      exceeds_estimate: actual > estimate,
      excess: Math.max(0, actual - estimate),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
