// PATCH /api/tinulung/food/menus/[id] — admin only: ubah menu
//       (nama, harga, kategori, deskripsi, tersedia, urutan, aktif).
// DELETE — admin only: hapus menu (foto ikut terhapus, CASCADE).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import {
  serializeMenu,
  validateMenuInput,
  UUID_RE,
} from "../../../../../lib/tinulung-merchant.js";

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!UUID_RE.test(String(id ?? ""))) {
    return fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND");
  }
  const body = await readJson(request);
  const check = validateMenuInput(body, { partial: true });
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  const entries = Object.entries(check.value);
  if (entries.length === 0) {
    return fail(serverErr(lang, "srv.merchant.no_changes"), 400, "INVALID_BODY");
  }
  try {
    const sets = entries.map(([col], i) => `${col} = $${i + 1}`);
    const values = entries.map(([, val]) => val);
    values.push(id);
    const { rows } = await query(
      `UPDATE tinulung_food_menus SET ${sets.join(", ")} WHERE id = $${values.length} RETURNING *`,
      values,
    );
    if (rows.length === 0) {
      return fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND");
    }
    return ok({ menu: serializeMenu(rows[0]) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function DELETE(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!UUID_RE.test(String(id ?? ""))) {
    return fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND");
  }
  try {
    const { rowCount } = await query(
      "DELETE FROM tinulung_food_menus WHERE id = $1",
      [id],
    );
    if (rowCount === 0) {
      return fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND");
    }
    return ok({ deleted: true });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
