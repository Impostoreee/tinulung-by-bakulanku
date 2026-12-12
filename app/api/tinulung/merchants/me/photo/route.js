// PUT/POST /api/tinulung/merchants/me/photo — ganti foto outlet
// (Batch B; Batch F: MANAGER+ sebagai bagian profil warung).
// multipart/form-data: merchant_id?, foto (JPG/PNG/WebP maks 5 MB,
// pola validator foto outlet Batch A). merchant_id kosong = outlet
// pertama yang bisa diakses. Anti-IDOR: outlet tanpa akses -> 404,
// peran kurang -> 403. SUSPENDED ditolak 403.
// Respons { merchant } bentuk sama seperti item GET /me.
import { ok, fail, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { requireMerchant } from "../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  serializeMerchantWithShop,
  merchantPhotoUrl,
  listMenusForMerchant,
} from "../../../../../lib/tinulung-merchant.js";
import { requireMerchantPermission } from "../../../../../lib/tinulung-merchant-access.js";
import {
  validateMerchantPhotoFile,
  saveMerchantPhotoFile,
  declaredBodyTooLarge,
} from "../../../../../lib/tinulung-doc-storage.js";

async function handleUpload(request) {
  const lang = await getServerLang();
  const auth = await requireMerchant(request);
  if (auth.error) return auth.error;
  // Body dinyatakan terlalu besar ditolak sebelum formData()
  // membaca seluruh unggahan (bug T-Merchant 12 Des 2026).
  if (declaredBodyTooLarge(request.headers)) {
    return fail(serverErr(lang, "srv.merchant.photo_too_big"), 400, "INVALID_FILE");
  }
  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(serverErr(lang, "srv.merchant.photo_invalid"), 400, "INVALID_FILE");
  }
  const merchantId = String(form.get("merchant_id") ?? "").trim();
  const foto = form.get("foto") ?? form.get("file");
  if (!foto || typeof foto === "string" || foto.size === 0) {
    return fail(serverErr(lang, "srv.merchant.photo_invalid"), 400, "INVALID_FILE");
  }
  // Ukuran/jenis dari metadata part diperiksa sebelum isi dibaca;
  // otorisasi outlet + SUSPENDED juga SEBELUM arrayBuffer() —
  // unggahan tanpa hak atas outlet ini tidak pernah dibaca isinya.
  const metaCheck = validateMerchantPhotoFile({
    fileName: foto.name,
    mimeType: foto.type,
    sizeBytes: foto.size,
    buffer: null,
  });
  if (!metaCheck.ok) {
    return fail(
      serverErr(
        lang,
        metaCheck.code === "PHOTO_TOO_BIG"
          ? "srv.merchant.photo_too_big"
          : "srv.merchant.photo_invalid",
      ),
      400,
      "INVALID_FILE",
    );
  }
  try {
    const access = await requireMerchantPermission(
      auth.user, merchantId || null, "profile.manage", { lang },
    );
    if (access.error) return access.error;
    const owned = access.merchant;
    if (owned.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    // Baru sekarang isi dibaca: validator memeriksa magic bytes,
    // bukan hanya ekstensi/MIME klaim klien. MIME tersimpan =
    // hasil deteksi isi.
    const buffer = Buffer.from(await foto.arrayBuffer());
    const fotoCheck = validateMerchantPhotoFile({
      fileName: foto.name,
      mimeType: foto.type,
      sizeBytes: foto.size,
      buffer,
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
    const updated = await withTransaction(async (client) => {
      await saveMerchantPhotoFile(client, {
        merchantId: owned.id,
        fileName: foto.name,
        mimeType: fotoCheck.detectedMime,
        buffer,
      });
      const { rows } = await client.query(
        `UPDATE tinulung_food_merchants SET foto_url = $1
          WHERE id = $2 RETURNING *`,
        [merchantPhotoUrl(owned.id), owned.id],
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
        { accessRole: access.role },
      ),
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export const PUT = handleUpload;
export const POST = handleUpload;
