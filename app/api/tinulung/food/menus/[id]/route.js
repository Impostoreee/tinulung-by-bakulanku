// PATCH /api/tinulung/food/menus/[id] — admin only: ubah menu.
// DELETE — admin only: hapus menu.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  const sets = [];
  const values = [];
  const push = (col, val) => {
    values.push(val);
    sets.push(`${col} = $${values.length}`);
  };
  if (body.nama != null) {
    const nama = String(body.nama).trim();
    if (!nama) return fail(serverErr(lang, "srv.food.menu_name_required"), 400, "INVALID_BODY");
    push("nama", nama);
  }
  if (body.harga != null) {
    const harga = Number(body.harga);
    if (!Number.isFinite(harga) || harga < 0) {
      return fail(serverErr(lang, "srv.food.menu_price_invalid"), 400, "INVALID_BODY");
    }
    push("harga", Math.round(harga));
  }
  if (body.kategori != null) push("kategori", String(body.kategori).trim());
  if (body.aktif != null) push("aktif", body.aktif === true);
  if (sets.length === 0) {
    return fail(serverErr(lang, "srv.food.menu_name_required"), 400, "INVALID_BODY");
  }
  try {
    values.push(id);
    const { rows } = await query(
      `UPDATE tinulung_food_menus SET ${sets.join(", ")} WHERE id = $${values.length} RETURNING *`,
      values,
    );
    if (rows.length === 0) {
      return fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND");
    }
    return ok({ menu: rows[0] });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function DELETE(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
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
