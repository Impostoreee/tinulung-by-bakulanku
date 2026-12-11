// PATCH /api/tinulung/food/merchants/[id] — admin only: ubah merchant.
//       Field lama (nama, alamat, jam_buka, jam_tutup, aktif) +
//       Batch B (jam_operasional, tutup_sementara_sampai,
//       tutup_sementara_alasan, is_open, telepon, latitude,
//       longitude) divalidasi validator yang sama dengan PATCH
//       pemilik. Respons { merchant } baris merchant + status_efektif
//       + checklist + menus (aditif dari bentuk lama).
// DELETE — admin only: hapus merchant (menu + foto ikut terhapus,
//       CASCADE).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import {
  serializeMerchantWithShop,
  listMenusForMerchant,
  validateMerchantUpdate,
  UUID_RE,
} from "../../../../../lib/tinulung-merchant.js";

const BATCH_B_FIELDS = [
  "jam_operasional",
  "tutup_sementara_sampai",
  "tutup_sementara_alasan",
  "is_open",
  "telepon",
  "latitude",
  "longitude",
];

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!UUID_RE.test(String(id ?? ""))) {
    return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
  }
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
  const extra = {};
  for (const key of BATCH_B_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, key)) extra[key] = body[key];
  }
  const check = validateMerchantUpdate(extra);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  for (const [col, val] of Object.entries(check.value)) push(col, val);
  if (sets.length === 0) {
    return fail(serverErr(lang, "srv.merchant.no_changes"), 400, "INVALID_BODY");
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
    const menus = await listMenusForMerchant(rows[0].id);
    return ok({
      merchant: {
        ...rows[0],
        ...serializeMerchantWithShop(rows[0], menus, { admin: true }),
      },
    });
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
    return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
  }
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
