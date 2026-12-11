// POST /api/tinulung/food/menus — admin only: tambah menu ke merchant.
// Body: { merchant_id, nama, harga (int >= 0), kategori?, aktif? }.
// Harga = harga jual ke pelanggan; KOMISI MERCHANT = 0 — BELUM
// DIPUTUSKAN Andrea (merchant dibayar penuh harga menu).
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const merchantId = String(body.merchant_id ?? "").trim();
  if (!merchantId) {
    return fail(serverErr(lang, "srv.food.merchant_required"), 400, "INVALID_BODY");
  }
  const nama = String(body.nama ?? "").trim();
  if (!nama) {
    return fail(serverErr(lang, "srv.food.menu_name_required"), 400, "INVALID_BODY");
  }
  const harga = Number(body.harga);
  if (!Number.isFinite(harga) || harga < 0 || !Number.isInteger(Math.round(harga))) {
    return fail(serverErr(lang, "srv.food.menu_price_invalid"), 400, "INVALID_BODY");
  }
  const kategori = String(body.kategori ?? "").trim();
  const aktif = body.aktif !== false;
  try {
    const found = await query(
      "SELECT id FROM tinulung_food_merchants WHERE id = $1",
      [merchantId],
    );
    if (found.rows.length === 0) {
      return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
    }
    const { rows } = await query(
      `INSERT INTO tinulung_food_menus (merchant_id, nama, harga, kategori, aktif)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [merchantId, nama, Math.round(harga), kategori, aktif],
    );
    return ok({ menu: rows[0] }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
