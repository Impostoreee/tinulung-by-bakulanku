// GET   /api/tinulung/merchants/me — profil + semua outlet yang
//       bisa diakses akun merchant yang sedang masuk (sesi MERCHANT):
//       outlet milik sendiri (access_role OWNER) + outlet tempat ia
//       staf aktif (MANAGER/STAFF, Batch F). Anti-IDOR lewat
//       listAccessibleMerchants. Respons { user, merchants: [...] }
//       (milik sendiri dulu, terlama dulu); tiap merchant memuat
//       access_role, parent_merchant_id, jam_operasional,
//       tutup_sementara_*, status_efektif, checklist, menus[].
//       Rekening hanya untuk OWNER, komisi disembunyikan dari STAFF
//       (serializeMerchant).
// PATCH /api/tinulung/merchants/me — ubah outlet yang bisa diakses.
//       Body { merchant_id?, nama?, alamat?, telepon?, latitude?,
//       longitude?, is_open?, jam_operasional?,
//       tutup_sementara_sampai? (ISO/null), tutup_sementara_alasan?,
//       bank_name?, account_number?, account_holder? }.
//       merchant_id kosong = outlet pertama yang bisa diakses.
//       Hak per field (merchantUpdateMinRole): hanya is_open =
//       STAFF boleh; profil/jam/tutup sementara = MANAGER+;
//       rekening = OWNER saja. Outlet tanpa akses -> 404, peran
//       kurang -> 403. SUSPENDED ditolak 403.
//       Respons { merchant } bentuk sama seperti item GET.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireMerchant, publicUser } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import {
  serializeMerchantWithShop,
  listMenusByMerchantIds,
  listMenusForMerchant,
  validateMerchantUpdate,
  accountHolderMatchesKtp,
} from "../../../../lib/tinulung-merchant.js";
import {
  listAccessibleMerchants,
  requireMerchantAccess,
  merchantUpdateMinRole,
} from "../../../../lib/tinulung-merchant-access.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  try {
    const rows = await listAccessibleMerchants(auth.user);
    const menusByMerchant = await listMenusByMerchantIds(rows.map((r) => r.id));
    const now = new Date();
    return ok({
      user: publicUser(auth.user),
      merchants: rows.map((row) =>
        serializeMerchantWithShop(row, menusByMerchant.get(row.id) || [], {
          now,
          accessRole: row.access_role,
        }),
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
  const check = validateMerchantUpdate(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  const entries = Object.entries(check.value);
  if (entries.length === 0) {
    return fail(serverErr(lang, "srv.merchant.no_changes"), 400, "INVALID_BODY");
  }
  try {
    const access = await requireMerchantAccess(
      auth.user,
      merchantId || null,
      merchantUpdateMinRole(entries.map(([col]) => col)),
      { lang },
    );
    if (access.error) return access.error;
    const outlet = access.merchant;
    if (outlet.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    // Aturan Andrea: nama rekening pencairan wajib sama dengan nama
    // KTP pemilik (owner_name), sama seperti saat pendaftaran.
    if (
      check.value.account_holder !== undefined &&
      !accountHolderMatchesKtp(outlet.owner_name, check.value.account_holder)
    ) {
      return fail(
        serverErr(lang, "srv.merchant.account_holder_mismatch_ktp"),
        400,
        "ACCOUNT_HOLDER_MISMATCH_KTP",
      );
    }
    const sets = entries.map(([col], i) => `${col} = $${i + 1}`);
    const values = entries.map(([, val]) => val);
    values.push(outlet.id);
    const { rows } = await query(
      `UPDATE tinulung_food_merchants SET ${sets.join(", ")}
        WHERE id = $${values.length}
        RETURNING *`,
      values,
    );
    const menus = await listMenusForMerchant(outlet.id);
    return ok({
      merchant: serializeMerchantWithShop(
        {
          ...rows[0],
          owner_name: outlet.owner_name,
          owner_email: outlet.owner_email,
          owner_phone: outlet.owner_phone,
        },
        menus,
        { accessRole: access.role },
      ),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
