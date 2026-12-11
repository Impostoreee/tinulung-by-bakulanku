// POST /api/tinulung/merchants/me/menus — pemilik menambah menu ke
// outletnya sendiri (Batch B). Body { merchant_id, nama, harga,
// kategori?, deskripsi?, tersedia?, urutan? } -> 201 { menu }.
// Anti-IDOR: merchant_id bukan milik sesi -> 404. Outlet SUSPENDED
// ditolak 403. Foto menu diunggah terpisah lewat
// PUT /api/tinulung/food/menus/[id]/photo.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import {
  serializeMenu,
  getOwnedMerchant,
  validateMenuInput,
} from "../../../../../lib/tinulung-merchant.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const merchantId = String(body.merchant_id ?? "").trim();
  if (!merchantId) {
    return fail(serverErr(lang, "srv.food.merchant_required"), 400, "INVALID_BODY");
  }
  const check = validateMenuInput(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  try {
    const owned = await getOwnedMerchant(merchantId, auth.user.id);
    if (!owned) {
      return fail(serverErr(lang, "srv.merchant.not_found"), 404, "NOT_FOUND");
    }
    if (owned.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    const v = check.value;
    const { rows } = await query(
      `INSERT INTO tinulung_food_menus
         (merchant_id, nama, harga, kategori, deskripsi, tersedia, urutan, aktif)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true) RETURNING *`,
      [
        owned.id,
        v.nama,
        v.harga,
        v.kategori ?? "",
        v.deskripsi ?? "",
        v.tersedia !== false,
        v.urutan ?? 0,
      ],
    );
    return ok({ menu: serializeMenu(rows[0]) }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
