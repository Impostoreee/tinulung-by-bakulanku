// POST /api/tinulung/food/menus — admin only: tambah menu ke merchant.
// Body: { merchant_id, nama, harga (int 0..Rp100 jt), kategori?,
// deskripsi?, tersedia?, urutan?, aktif? } (Batch B menambah
// deskripsi/tersedia/urutan). Harga = harga jual ke pelanggan;
// komisi merchant 10% (keputusan Andrea 11 Des 2026, migrasi 034).
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  serializeMenu,
  validateMenuInput,
  UUID_RE,
} from "../../../../lib/tinulung-merchant.js";

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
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
  if (!UUID_RE.test(merchantId)) {
    return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
  }
  try {
    const found = await query(
      "SELECT id FROM tinulung_food_merchants WHERE id = $1",
      [merchantId],
    );
    if (found.rows.length === 0) {
      return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
    }
    const v = check.value;
    const { rows } = await query(
      `INSERT INTO tinulung_food_menus
         (merchant_id, nama, harga, kategori, deskripsi, tersedia, urutan, aktif)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        merchantId,
        v.nama,
        v.harga,
        v.kategori ?? "",
        v.deskripsi ?? "",
        v.tersedia !== false,
        v.urutan ?? 0,
        v.aktif !== false,
      ],
    );
    return ok({ menu: serializeMenu(rows[0]) }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
