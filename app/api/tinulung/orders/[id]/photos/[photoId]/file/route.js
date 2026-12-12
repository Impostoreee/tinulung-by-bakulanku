// GET /api/tinulung/orders/[id]/photos/[photoId]/file — unduh file
// foto bukti order. BUKAN URL publik: hanya admin, driver yang
// ditugaskan ke order itu, atau pelanggan pemilik order (sesi backend).
// File tersimpan sebagai bytea di Postgres (migrasi 018), dikirim
// langsung dengan Content-Type aslinya.
import { fail, dbErrorResponse } from "../../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../../lib/i18n/server-errors";
import { getSessionUser } from "../../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../../lib/tinulung-db.js";
import {
  getOrderPhotoFile,
  safeFileName,
} from "../../../../../../../lib/tinulung-doc-storage.js";
import { makeThumbnail, thumbWidthParam } from "../../../../../../../lib/tinulung-thumb.js";

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id, photoId } = await context.params;
  try {
    const { rows: orderRows } = await query(
      "SELECT id, customer_id, driver_id FROM tinulung_orders WHERE id = $1 LIMIT 1",
      [id],
    );
    const order = orderRows[0];
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    const user = await getSessionUser(request);
    const allowed =
      user &&
      (user.role === "ADMIN" ||
        (user.role === "CUSTOMER" && order.customer_id === user.id) ||
        (user.role === "DRIVER" && user.driver_id && order.driver_id === user.driver_id));
    if (!allowed) {
      return fail(serverErr(lang, "srv.order.forbidden_view"), 403, "FORBIDDEN");
    }
    const { rows } = await query(
      `SELECT id, order_id, file_name, mime_type
         FROM tinulung_order_photos
        WHERE id = $1 AND order_id = $2 LIMIT 1`,
      [photoId, id],
    );
    const photo = rows[0];
    if (!photo) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    const stored = await getOrderPhotoFile(photoId);
    if (!stored) return fail(serverErr(lang, "srv.order.not_found"), 404, "FILE_NOT_FOUND");
    // ?thumb=<lebar>: versi kecil untuk thumbnail foto bukti
    // (performa 12 Des 2026); gagal = berkas asli.
    const thumbW = thumbWidthParam(request);
    const thumb = thumbW
      ? await makeThumbnail(stored.data, stored.mime_type, thumbW)
      : null;
    const body = thumb ? thumb.data : stored.data; // Buffer dari bytea
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": thumb ? thumb.contentType : stored.mime_type || "application/octet-stream",
        "Content-Disposition": `inline; filename="${safeFileName(stored.file_name)}"`,
        "Content-Length": String(body.length),
        // Berkas asli: jangan cache. Thumbnail: cache privat browser
        // pemilik saja (foto per id tidak berubah), pola dokumen.
        "Cache-Control": thumb ? "private, max-age=86400, immutable" : "private, no-store",
      },
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
