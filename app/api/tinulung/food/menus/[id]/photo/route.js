// GET     /api/tinulung/food/menus/[id]/photo — foto menu (bytea di
//         tinulung_food_menu_photo_files, migrasi 035). Publik HANYA
//         bila merchant-nya tampil ke pelanggan (APPROVED + aktif +
//         checklist lengkap + buka efektif); selain itu hanya yang
//         punya akses outlet itu (pemilik/staf aktif, Batch F) atau
//         admin.
// PUT/POST (multipart: foto, JPG/PNG/WebP maks 5 MB — validator
//         foto outlet Batch A dipakai ulang) — unggah/ganti foto
//         menu, MANAGER+ outlet itu atau admin. Outlet SUSPENDED
//         ditolak 403 untuk sesi merchant (admin tetap boleh).
//         foto_url menu diisi path route ini. Respons { menu }.
import { ok, fail, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { getSessionUser } from "../../../../../../lib/tinulung-auth.js";
import { withTransaction } from "../../../../../../lib/tinulung-db.js";
import {
  serializeMenu,
  menuPhotoUrl,
  getMenuWithMerchant,
  listMenusForMerchant,
  saveMenuPhotoFile,
  getMenuPhotoFile,
} from "../../../../../../lib/tinulung-merchant.js";
import { tampilKePelanggan } from "../../../../../../lib/tinulung-merchant-hours.js";
import {
  resolveMerchantAccess,
  merchantRoleAtLeast,
} from "../../../../../../lib/tinulung-merchant-access.js";
import {
  validateMerchantPhotoFile,
  detectFileMimeType,
  safeFileName,
  declaredBodyTooLarge,
} from "../../../../../../lib/tinulung-doc-storage.js";

// Peran sesi di outlet menu ini: "ADMIN", access_role merchant
// (OWNER/MANAGER/STAFF), atau null bila tidak punya akses.
async function outletRole(user, merchant) {
  if (!user) return null;
  if (user.role === "ADMIN") return "ADMIN";
  if (user.role !== "MERCHANT") return null;
  const access = await resolveMerchantAccess(user, merchant.id).catch(() => null);
  return access?.access_role ?? null;
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  try {
    const found = await getMenuWithMerchant(id);
    if (!found) {
      return fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND");
    }
    const menus = await listMenusForMerchant(found.merchant.id);
    const isPublic = tampilKePelanggan(found.merchant, menus);
    if (!isPublic) {
      const user = await getSessionUser(request).catch(() => null);
      if (!(await outletRole(user, found.merchant))) {
        return fail(
          serverErr(lang, "srv.food.menu_photo_forbidden"),
          403,
          "FORBIDDEN",
        );
      }
    }
    const stored = await getMenuPhotoFile(found.menu.id);
    if (!stored) {
      return fail(
        serverErr(lang, "srv.food.menu_photo_not_found"),
        404,
        "FILE_NOT_FOUND",
      );
    }
    // Content-Type dari deteksi isi file (baris lama bisa menyimpan
    // MIME klaim yang salah); isi tak dikenal tidak disajikan sebagai
    // gambar. nosniff: browser tidak menebak jenis lain.
    const detectedMime = detectFileMimeType(stored.data);
    return new Response(stored.data, {
      status: 200,
      headers: {
        "Content-Type": detectedMime || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `inline; filename="${safeFileName(stored.file_name)}"`,
        "Content-Length": String(stored.file_size_bytes),
        "Cache-Control": isPublic ? "public, max-age=300" : "private, no-store",
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

async function handleUpload(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  const user = await getSessionUser(request).catch(() => null);
  if (!user || (user.role !== "MERCHANT" && user.role !== "ADMIN")) {
    return fail(serverErr(lang, "srv.food.menu_photo_forbidden"), 403, "FORBIDDEN");
  }
  if (declaredBodyTooLarge(request.headers)) {
    return fail(serverErr(lang, "srv.food.menu_photo_too_big"), 400, "INVALID_FILE");
  }
  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(serverErr(lang, "srv.food.menu_photo_invalid"), 400, "INVALID_FILE");
  }
  const foto = form.get("foto") ?? form.get("file");
  if (!foto || typeof foto === "string" || foto.size === 0) {
    return fail(serverErr(lang, "srv.food.menu_photo_invalid"), 400, "INVALID_FILE");
  }
  // Metadata dulu; otorisasi outlet menu ini (anti-IDOR, peran
  // MANAGER+, SUSPENDED) SEBELUM isi file dibaca ke buffer.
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
          ? "srv.food.menu_photo_too_big"
          : "srv.food.menu_photo_invalid",
      ),
      400,
      "INVALID_FILE",
    );
  }
  try {
    const found = await getMenuWithMerchant(id);
    const role = found ? await outletRole(user, found.merchant) : null;
    if (!found || !role) {
      // Menu outlet tanpa akses = 404 (anti-IDOR, tidak bocor).
      return fail(serverErr(lang, "srv.food.menu_not_found"), 404, "NOT_FOUND");
    }
    if (role !== "ADMIN" && !merchantRoleAtLeast(role, "MANAGER")) {
      return fail(serverErr(lang, "srv.merchant.role_forbidden"), 403, "MERCHANT_ROLE_FORBIDDEN");
    }
    if (user.role === "MERCHANT" && found.merchant.status === "SUSPENDED") {
      return fail(serverErr(lang, "srv.merchant.suspended_locked"), 403, "SUSPENDED");
    }
    // Baru sekarang isi dibaca: magic bytes diperiksa validator,
    // MIME tersimpan = hasil deteksi isi.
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
            ? "srv.food.menu_photo_too_big"
            : "srv.food.menu_photo_invalid",
        ),
        400,
        "INVALID_FILE",
      );
    }
    const updated = await withTransaction(async (client) => {
      await saveMenuPhotoFile(client, {
        menuId: found.menu.id,
        fileName: foto.name,
        mimeType: fotoCheck.detectedMime,
        buffer,
      });
      const { rows } = await client.query(
        `UPDATE tinulung_food_menus SET foto_url = $1
          WHERE id = $2 RETURNING *`,
        [menuPhotoUrl(found.menu.id), found.menu.id],
      );
      return rows[0];
    });
    return ok({ menu: serializeMenu(updated) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export const PUT = handleUpload;
export const POST = handleUpload;
