// PATCH /api/tinulung/food/merchants/[id] — admin only: ubah merchant.
// DELETE — admin only: hapus merchant (menu ikut terhapus, CASCADE).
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
    if (!nama) return fail(serverErr(lang, "srv.food.merchant_name_required"), 400, "INVALID_BODY");
    if (nama.length > 120) return fail(serverErr(lang, "srv.food.merchant_name_too_long"), 400, "INVALID_BODY");
    push("nama", nama);
  }
  if (body.alamat != null) push("alamat", String(body.alamat).trim());
  if (body.jam_buka != null) push("jam_buka", String(body.jam_buka).trim());
  if (body.jam_tutup != null) push("jam_tutup", String(body.jam_tutup).trim());
  if (body.aktif != null) push("aktif", body.aktif === true);
  if (sets.length === 0) {
    return fail(serverErr(lang, "srv.food.merchant_name_required"), 400, "INVALID_BODY");
  }
  try {
    values.push(id);
    const { rows } = await query(
      `UPDATE tinulung_food_merchants SET ${sets.join(", ")} WHERE id = $${values.length} RETURNING *`,
      values,
    );
    if (rows.length === 0) {
      return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
    }
    return ok({ merchant: rows[0] });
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
      "DELETE FROM tinulung_food_merchants WHERE id = $1",
      [id],
    );
    if (rowCount === 0) {
      return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
    }
    return ok({ deleted: true });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
