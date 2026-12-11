// PATCH  /api/tinulung/merchants/me/promos/[id] — ubah promo /
//        aktif-nonaktif (Batch F Fase 2, MANAGER+ izin promo.manage
//        di outlet pemilik promo itu). Body parsial { nama?,
//        persen_diskon?, min_belanja?, maks_diskon? (null = tanpa
//        batas), mulai_at?, selesai_at?, kuota? (null = tanpa
//        kuota), aktif? } digabung baris lama lalu divalidasi utuh.
//        Kuota baru tidak boleh di bawah kuota_terpakai. Outlet
//        promo ditentukan dari baris promo + akses sesi (anti-IDOR:
//        promo outlet lain / tidak ada sama-sama 404; peran kurang
//        di outlet itu 403). Mengubah promo TIDAK mengubah snapshot
//        order yang sudah berjalan.
// DELETE — hapus promo. Promo yang sudah pernah dipakai order
//        (ada order menunjuknya, termasuk yang batal) TIDAK dihapus
//        keras: hanya dinonaktifkan (aktif=false) supaya riwayat/
//        statement utuh -> { deleted: false, deactivated: true,
//        promo }. Promo belum pernah dipakai dihapus -> { deleted:
//        true }. Outlet SUSPENDED ditolak 403 untuk keduanya.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { requireMerchantPermission } from "../../../../../../lib/tinulung-merchant-access.js";
import {
  validateMerchantPromoInput,
  serializeMerchantPromo,
  getMerchantPromoById,
} from "../../../../../../lib/tinulung-merchant-promo.js";

const PROMO_FIELDS = [
  "nama",
  "persen_diskon",
  "min_belanja",
  "maks_diskon",
  "mulai_at",
  "selesai_at",
  "kuota",
  "aktif",
];

// Promo + gerbang promo.manage di outletnya. Promo tidak ada dan
// promo outlet yang tidak bisa diakses sesi sama-sama 404.
async function promoAccessOrError(auth, promoId, lang) {
  const promo = await getMerchantPromoById(query, promoId);
  if (!promo) {
    return { error: fail(serverErr(lang, "srv.merchant.promo_not_found"), 404, "NOT_FOUND") };
  }
  const access = await requireMerchantPermission(
    auth.user, promo.merchant_id, "promo.manage", { lang },
  );
  if (access.error) {
    // 404 dari gerbang = outlet promo ini bukan outlet sesi:
    // samakan dengan promo tidak ditemukan (anti-IDOR).
    if (access.status === 404) {
      return { error: fail(serverErr(lang, "srv.merchant.promo_not_found"), 404, "NOT_FOUND") };
    }
    return access;
  }
  if (access.merchant.status === "SUSPENDED") {
    return { error: fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED") };
  }
  return { promo, access };
}

export async function PATCH(request, context) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = await readJson(request);
  try {
    const found = await promoAccessOrError(auth, id, lang);
    if (found.error) return found.error;
    const { promo } = found;
    const merged = {
      nama: promo.nama,
      persen_diskon: promo.persen_diskon,
      min_belanja: promo.min_belanja,
      maks_diskon: promo.maks_diskon,
      mulai_at: promo.mulai_at,
      selesai_at: promo.selesai_at,
      kuota: promo.kuota,
      aktif: promo.aktif,
    };
    let touched = false;
    for (const key of PROMO_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body, key)) {
        merged[key] = body[key];
        touched = true;
      }
    }
    if (!touched) {
      return fail(serverErr(lang, "srv.merchant.no_changes"), 400, "INVALID_BODY");
    }
    const check = validateMerchantPromoInput(merged);
    if (check.error) {
      return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
    }
    const v = check.value;
    if (v.kuota != null && v.kuota < Number(promo.kuota_terpakai || 0)) {
      return fail(
        serverErr(lang, "srv.merchant.promo_quota_below_used"),
        400,
        "INVALID_BODY",
      );
    }
    const { rows } = await query(
      `/*mpromo:update*/ UPDATE tinulung_merchant_promos
          SET nama = $2, persen_diskon = $3, min_belanja = $4,
              maks_diskon = $5, mulai_at = $6, selesai_at = $7,
              kuota = $8, aktif = $9
        WHERE id = $1 AND merchant_id = $10
        RETURNING *`,
      [
        promo.id,
        v.nama,
        v.persen_diskon,
        v.min_belanja,
        v.maks_diskon,
        v.mulai_at,
        v.selesai_at,
        v.kuota,
        v.aktif,
        promo.merchant_id,
      ],
    );
    if (rows.length === 0) {
      return fail(serverErr(lang, "srv.merchant.promo_not_found"), 404, "NOT_FOUND");
    }
    return ok({ promo: serializeMerchantPromo(rows[0]) });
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
    const found = await promoAccessOrError(auth, id, lang);
    if (found.error) return found.error;
    const { promo } = found;
    const { rows: usedRows } = await query(
      `/*mpromo:used-count*/ SELECT COUNT(*)::int AS total
         FROM tinulung_orders WHERE merchant_promo_id = $1`,
      [promo.id],
    );
    const used = Number(usedRows[0]?.total || 0) > 0
      || Number(promo.kuota_terpakai || 0) > 0;
    if (used) {
      // Sudah pernah dipakai: nonaktifkan saja. Snapshot order
      // (kolom + fare_snapshot) tidak disentuh.
      const { rows } = await query(
        `/*mpromo:deactivate*/ UPDATE tinulung_merchant_promos
            SET aktif = false
          WHERE id = $1 AND merchant_id = $2
          RETURNING *`,
        [promo.id, promo.merchant_id],
      );
      return ok({
        deleted: false,
        deactivated: true,
        promo: serializeMerchantPromo(rows[0] ?? promo),
      });
    }
    const { rowCount } = await query(
      `/*mpromo:delete*/ DELETE FROM tinulung_merchant_promos
        WHERE id = $1 AND merchant_id = $2`,
      [promo.id, promo.merchant_id],
    );
    if (rowCount === 0) {
      return fail(serverErr(lang, "srv.merchant.promo_not_found"), 404, "NOT_FOUND");
    }
    return ok({ deleted: true, deactivated: false });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
