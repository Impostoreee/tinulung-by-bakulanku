// PATCH  /api/tinulung/merchants/me/menus/[id] — pemilik mengubah
//        menu outletnya (nama, harga, kategori, deskripsi,
//        tersedia/habis, urutan, aktif). Respons { menu }.
// DELETE /api/tinulung/merchants/me/menus/[id] — pemilik menghapus
//        menu (foto ikut terhapus, CASCADE). Respons { deleted }.
// Anti-IDOR via join owner: menu outlet orang lain -> 404.
// Outlet SUSPENDED: perubahan ditolak 403.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import {
  serializeMenu,
  getMenuWithMerchant,
  validateMenuInput,
} from "../../../../../../lib/tinulung-merchant.js";

// Menu milik sesi atau respons error siap kirim.
async function ownedMenuOrError(lang, auth, id) {
  const found = await getMenuWithMerchant(id);
  if (!found || found.merchant.owner_user_id !== auth.user.id) {
    return {
      error: fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND"),
    };
  }
  if (found.merchant.status === "SUSPENDED") {
    return {
      error: fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED"),
    };
  }
  return found;
}

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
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
    const found = await ownedMenuOrError(lang, auth, id);
    if (found.error) return found.error;
    const sets = entries.map(([col], i) => `${col} = $${i + 1}`);
    const values = entries.map(([, val]) => val);
    values.push(found.menu.id);
    const { rows } = await query(
      `UPDATE tinulung_food_menus SET ${sets.join(", ")}
        WHERE id = $${values.length} RETURNING *`,
      values,
    );
    return ok({ menu: serializeMenu(rows[0]) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function DELETE(request, context) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    const found = await ownedMenuOrError(lang, auth, id);
    if (found.error) return found.error;
    await query("DELETE FROM tinulung_food_menus WHERE id = $1", [found.menu.id]);
    return ok({ deleted: true });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
