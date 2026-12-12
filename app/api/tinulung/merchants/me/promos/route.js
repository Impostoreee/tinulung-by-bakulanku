// GET  /api/tinulung/merchants/me/promos?merchant_id= — daftar promo
//      satu outlet (Batch F Fase 2, MANAGER+ lewat izin promo.manage;
//      STAFF 403). merchant_id kosong = outlet pertama yang bisa
//      diakses sesi. Anti-IDOR: outlet tanpa akses -> 404.
//      Respons { merchant_id, role, promos: [...], limit, truncated,
//      has_more }: daftar dibatasi 100 promo terbaru; truncated/
//      has_more=true bila masih ada promo lebih lama yang tidak
//      ditampilkan (batas tidak senyap).
// POST /api/tinulung/merchants/me/promos — buat promo outlet itu.
//      Body { merchant_id?, nama, persen_diskon (1-90), min_belanja?,
//      maks_diskon? (null = tanpa batas), mulai_at, selesai_at,
//      kuota? (null = tanpa kuota), aktif? } -> 201 { promo }.
//      Outlet SUSPENDED ditolak 403 (pola menu).
// Diskon promo ditanggung warung; komisi dihitung dari total
// makanan setelah diskon (migrasi 040).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { requireMerchantPermission } from "../../../../../lib/tinulung-merchant-access.js";
import {
  validateMerchantPromoInput,
  serializeMerchantPromo,
  listMerchantPromos,
  MERCHANT_PROMO_LIST_LIMIT,
} from "../../../../../lib/tinulung-merchant-promo.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const merchantId = new URL(request.url).searchParams.get("merchant_id");
  try {
    const access = await requireMerchantPermission(
      auth.user, merchantId || null, "promo.manage", { lang },
    );
    if (access.error) return access.error;
    // Minta satu lebih banyak dari batas untuk penanda terpotong.
    const rows = await listMerchantPromos(query, access.merchant.id, {
      limit: MERCHANT_PROMO_LIST_LIMIT + 1,
    });
    const truncated = rows.length > MERCHANT_PROMO_LIST_LIMIT;
    const promos = rows.slice(0, MERCHANT_PROMO_LIST_LIMIT);
    return ok({
      merchant_id: access.merchant.id,
      role: access.role,
      promos: promos.map((row) => serializeMerchantPromo(row)),
      limit: MERCHANT_PROMO_LIST_LIMIT,
      truncated,
      has_more: truncated,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  const check = validateMerchantPromoInput(body);
  if (check.error) {
    return fail(serverErr(lang, check.error.key), check.error.status, check.error.code);
  }
  try {
    const access = await requireMerchantPermission(
      auth.user,
      String(body.merchant_id ?? "").trim() || null,
      "promo.manage",
      { lang },
    );
    if (access.error) return access.error;
    if (access.merchant.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    const v = check.value;
    const { rows } = await query(
      `/*mpromo:create*/ INSERT INTO tinulung_merchant_promos
         (merchant_id, nama, persen_diskon, min_belanja, maks_diskon,
          mulai_at, selesai_at, kuota, aktif)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        access.merchant.id,
        v.nama,
        v.persen_diskon,
        v.min_belanja,
        v.maks_diskon,
        v.mulai_at,
        v.selesai_at,
        v.kuota,
        v.aktif,
      ],
    );
    return ok({ promo: serializeMerchantPromo(rows[0]) }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
