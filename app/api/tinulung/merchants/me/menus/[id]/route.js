// PATCH  /api/tinulung/merchants/me/menus/[id] — ubah menu outlet
//        (nama, harga, kategori, deskripsi, tersedia/habis, urutan,
//        aktif). Respons { menu }. Batch F: hanya tersedia/habis =
//        STAFF boleh; perubahan lain = MANAGER+.
// DELETE /api/tinulung/merchants/me/menus/[id] — hapus menu (foto
//        ikut terhapus, CASCADE), MANAGER+. Respons { deleted }.
// Anti-IDOR: menu outlet tanpa akses sesi -> 404; peran kurang
// -> 403. Outlet SUSPENDED: perubahan ditolak 403.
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
import {
  requireMerchantAccess,
  menuUpdateMinRole,
} from "../../../../../../lib/tinulung-merchant-access.js";

// Menu outlet yang bisa diakses sesi (peran >= minRole) atau respons
// error siap kirim. Menu tidak ada / outlet tanpa akses sama-sama
// 404 menu_not_found (anti-IDOR); peran kurang 403 dari helper.
async function accessibleMenuOrError(lang, auth, id, minRole) {
  const found = await getMenuWithMerchant(id);
  if (!found) {
    return {
      error: fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND"),
    };
  }
  const access = await requireMerchantAccess(auth.user, found.merchant.id, minRole, { lang });
  if (access.error) {
    if (access.status === 404) {
      return {
        error: fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND"),
      };
    }
    return { error: access.error };
  }
  if (found.merchant.status === "SUSPENDED") {
    return {
      error: fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED"),
    };
  }
  return { ...found, role: access.role };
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
    const found = await accessibleMenuOrError(lang, auth, id, menuUpdateMinRole(entries.map(([col]) => col)));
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
    const found = await accessibleMenuOrError(lang, auth, id, "MANAGER");
    if (found.error) return found.error;
    await query("DELETE FROM tinulung_food_menus WHERE id = $1", [found.menu.id]);
    return ok({ deleted: true });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
