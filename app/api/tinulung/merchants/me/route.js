// GET   /api/tinulung/merchants/me — profil + outlet milik akun
//       merchant yang sedang masuk (sesi MERCHANT). Anti-IDOR: hanya
//       merchant dengan owner_user_id = user sesi yang dikembalikan.
//       Respons { user, merchants: [...] } (terlama dulu); tiap
//       merchant memuat jam_operasional, tutup_sementara_*,
//       status_efektif { buka, alasan }, checklist syarat tampil
//       { foto_outlet, jam_operasional, menu_berfoto, lengkap },
//       dan menus[] lengkap miliknya (Batch B).
// PATCH /api/tinulung/merchants/me — ubah outlet milik sendiri.
//       Body { merchant_id, nama?, alamat?, telepon?, latitude?,
//       longitude?, is_open?, jam_operasional?,
//       tutup_sementara_sampai? (ISO/null), tutup_sementara_alasan?,
//       bank_name?, account_number?, account_holder? }.
//       Anti-IDOR: merchant_id bukan milik sesi -> 404. SUSPENDED
//       ditolak 403; PENDING/REJECTED/APPROVED boleh mengubah.
//       Respons { merchant } bentuk sama seperti item GET.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireMerchant, publicUser } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  serializeMerchantWithShop,
  listMerchantsForOwner,
  listMenusByMerchantIds,
  listMenusForMerchant,
  getOwnedMerchant,
  validateMerchantUpdate,
} from "../../../../lib/tinulung-merchant.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  try {
    const rows = await listMerchantsForOwner(auth.user.id);
    const menusByMerchant = await listMenusByMerchantIds(rows.map((r) => r.id));
    const now = new Date();
    return ok({
      user: publicUser(auth.user),
      merchants: rows.map((row) =>
        serializeMerchantWithShop(row, menusByMerchant.get(row.id) || [], { now }),
      ),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function PATCH(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const merchantId = String(body.merchant_id ?? "").trim();
  if (!merchantId) {
    return fail(serverErr(lang, "srv.food.merchant_required"), 400, "INVALID_BODY");
  }
  const check = validateMerchantUpdate(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  const entries = Object.entries(check.value);
  if (entries.length === 0) {
    return fail(serverErr(lang, "srv.merchant.no_changes"), 400, "INVALID_BODY");
  }
  try {
    const owned = await getOwnedMerchant(merchantId, auth.user.id);
    if (!owned) {
      return fail(serverErr(lang, "srv.merchant.not_found"), 404, "NOT_FOUND");
    }
    if (owned.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    const sets = entries.map(([col], i) => `${col} = $${i + 1}`);
    const values = entries.map(([, val]) => val);
    values.push(owned.id, auth.user.id);
    const { rows } = await query(
      `UPDATE tinulung_food_merchants SET ${sets.join(", ")}
        WHERE id = $${values.length - 1} AND owner_user_id = $${values.length}
        RETURNING *`,
      values,
    );
    const menus = await listMenusForMerchant(owned.id);
    return ok({
      merchant: serializeMerchantWithShop(
        {
          ...rows[0],
          owner_name: owned.owner_name,
          owner_email: owned.owner_email,
          owner_phone: owned.owner_phone,
        },
        menus,
      ),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
