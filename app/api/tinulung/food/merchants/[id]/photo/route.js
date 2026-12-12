// GET /api/tinulung/food/merchants/[id]/photo — foto outlet merchant
// (bytea di tinulung_food_merchant_photo_files, migrasi 034).
// Publik HANYA bila merchant APPROVED + aktif (tampil di wizard
// T-Food). Status lain (PENDING/REJECTED/SUSPENDED) atau tidak aktif:
// hanya yang punya akses outlet itu (pemilik/staf aktif, Batch F)
// atau admin.
import { fail, dbErrorResponse } from "../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../lib/i18n/server-errors";
import { getSessionUser } from "../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../lib/tinulung-db.js";
import { resolveMerchantAccess } from "../../../../../../lib/tinulung-merchant-access.js";
import {
  getMerchantPhotoFile,
  detectFileMimeType,
  safeFileName,
} from "../../../../../../lib/tinulung-doc-storage.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  if (!UUID_RE.test(String(id ?? ""))) {
    return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
  }
  try {
    const { rows } = await query(
      `SELECT id, status, aktif, owner_user_id
         FROM tinulung_food_merchants WHERE id = $1 LIMIT 1`,
      [id],
    );
    const merchant = rows[0];
    if (!merchant) {
      return fail(serverErr(lang, "srv.food.merchant_not_found"), 404, "NOT_FOUND");
    }
    const isPublic = merchant.status === "APPROVED" && merchant.aktif === true;
    if (!isPublic) {
      const user = await getSessionUser(request).catch(() => null);
      const allowed =
        user &&
        (user.role === "ADMIN" ||
          (user.role === "MERCHANT" &&
            (await resolveMerchantAccess(user, merchant.id).catch(() => null))));
      if (!allowed) {
        return fail(
          serverErr(lang, "srv.merchant.photo_forbidden"),
          403,
          "FORBIDDEN",
        );
      }
    }
    const stored = await getMerchantPhotoFile(id);
    if (!stored) {
      return fail(serverErr(lang, "srv.merchant.photo_not_found"), 404, "FILE_NOT_FOUND");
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
        // Foto publik boleh di-cache sebentar; foto non-publik tidak
        // boleh masuk cache bersama (privat per sesi pemilik/admin).
        "Cache-Control": isPublic ? "public, max-age=300" : "private, no-store",
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
