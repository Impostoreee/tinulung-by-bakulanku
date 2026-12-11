// PUT/POST /api/tinulung/merchants/me/photo — pemilik mengganti
// foto outletnya (Batch B; Batch A hanya punya unggah saat
// pendaftaran + GET publik/pemilik di
// /api/tinulung/food/merchants/[id]/photo).
// multipart/form-data: merchant_id, foto (JPG/PNG/WebP maks 5 MB,
// pola validator foto outlet Batch A). Anti-IDOR: outlet bukan
// milik sesi -> 404. SUSPENDED ditolak 403.
// Respons { merchant } bentuk sama seperti item GET /me.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  serializeMerchantWithShop,
  merchantPhotoUrl,
  getOwnedMerchant,
  listMenusForMerchant,
} from "../../../../../lib/tinulung-merchant.js";
import {
  validateMerchantPhotoFile,
  saveMerchantPhotoFile,
} from "../../../../../lib/tinulung-doc-storage.js";

async function handleUpload(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(serverErr(lang, "srv.merchant.photo_invalid"), 400, "INVALID_FILE");
  }
  const merchantId = String(form.get("merchant_id") ?? "").trim();
  if (!merchantId) {
    return fail(serverErr(lang, "srv.food.merchant_required"), 400, "INVALID_BODY");
  }
  const foto = form.get("foto") ?? form.get("file");
  if (!foto || typeof foto === "string" || foto.size === 0) {
    return fail(serverErr(lang, "srv.merchant.photo_invalid"), 400, "INVALID_FILE");
  }
  const fotoCheck = validateMerchantPhotoFile({
    fileName: foto.name,
    mimeType: foto.type,
    sizeBytes: foto.size,
  });
  if (!fotoCheck.ok) {
    return fail(
      serverErr(
        lang,
        fotoCheck.code === "PHOTO_TOO_BIG"
          ? "srv.merchant.photo_too_big"
          : "srv.merchant.photo_invalid",
      ),
      400,
      "INVALID_FILE",
    );
  }
  try {
    const owned = await getOwnedMerchant(merchantId, auth.user.id);
    if (!owned) {
      return fail(serverErr(lang, "srv.merchant.not_found"), 404, "NOT_FOUND");
    }
    if (owned.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    const buffer = Buffer.from(await foto.arrayBuffer());
    const updated = await withTransaction(async (client) => {
      await saveMerchantPhotoFile(client, {
        merchantId: owned.id,
        fileName: foto.name,
        mimeType: foto.type,
        buffer,
      });
      const { rows } = await client.query(
        `UPDATE tinulung_food_merchants SET foto_url = $1
          WHERE id = $2 AND owner_user_id = $3 RETURNING *`,
        [merchantPhotoUrl(owned.id), owned.id, auth.user.id],
      );
      return rows[0];
    });
    const menus = await listMenusForMerchant(owned.id);
    return ok({
      merchant: serializeMerchantWithShop(
        {
          ...updated,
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

export const PUT = handleUpload;
export const POST = handleUpload;
