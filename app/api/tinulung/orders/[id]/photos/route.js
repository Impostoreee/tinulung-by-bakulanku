// GET /api/tinulung/orders/[id]/photos — daftar foto bukti order.
// POST /api/tinulung/orders/[id]/photos — driver yang ditugaskan
// mengunggah foto bukti (multipart { photo_type, file }).
//
// Aturan Andrea 11 Des 2026 (migrasi 018): layanan T-Delivere, T-Shop,
// T-Mart, T-Food wajib foto PICKUP (pesanan diambil) sebelum mulai
// perjalanan dan foto DELIVERY (pesanan diterima penerima) sebelum
// order selesai. Penegakannya di PATCH /orders/[id]; route ini hanya
// menerima unggahan pada status yang masuk akal:
//   PICKUP   — saat order ARRIVED atau IN_TRIP;
//   DELIVERY — saat order IN_TRIP.
// Upload ulang menimpa foto lama (satu foto per jenis per order).
// File: gambar JPG/PNG/WebP maks 5 MB, disimpan sebagai bytea
// (pola yang sama seperti dokumen driver).
import {
  ok,
  fail,
  dbErrorResponse,
  ORDER_PHOTO_TYPES,
  orderNeedsPhotos,
  serializeOrderPhoto,
} from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr, serverErrForMessage } from "../../../../../lib/i18n/server-errors";
import { getDriver, getSessionUser } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  validateOrderPhotoFile,
  saveOrderPhotoFile,
  declaredBodyTooLarge,
  stripImageMetadata,
  safeFileName,
} from "../../../../../lib/tinulung-doc-storage.js";

async function loadOrder(id) {
  const { rows } = await query("SELECT * FROM tinulung_orders WHERE id = $1 LIMIT 1", [id]);
  return rows[0] ?? null;
}

// Akses baca foto = akses baca order: admin, pelanggan pemilik,
// atau driver yang ditugaskan.
async function canViewOrder(request, order) {
  const user = await getSessionUser(request);
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.role === "CUSTOMER" && order.customer_id === user.id) return true;
  if (user.role === "DRIVER" && user.driver_id && order.driver_id === user.driver_id) return true;
  return false;
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  try {
    const order = await loadOrder(id);
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    if (!(await canViewOrder(request, order))) {
      return fail(serverErr(lang, "srv.order.forbidden_view"), 403, "FORBIDDEN");
    }
    const { rows } = await query(
      `SELECT id, order_id, photo_type, file_name, created_at
         FROM tinulung_order_photos
        WHERE order_id = $1 ORDER BY photo_type`,
      [id],
    );
    return ok({ photos: rows.map((r) => serializeOrderPhoto(r, id)) });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  // Hanya driver yang ditugaskan — admin tidak mengunggah atas nama
  // driver (foto harus benar-benar diambil driver di lapangan).
  const driver = await getDriver(request);
  if (!driver) {
    return fail(serverErr(lang, "srv.order.photo_driver_only"), 403, "FORBIDDEN");
  }
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return fail(serverErr(lang, "srv.order.photo_file_required"), 400, "INVALID_BODY");
  }
  try {
    const order = await loadOrder(id);
    if (!order) return fail(serverErr(lang, "srv.order.not_found"), 404, "NOT_FOUND");
    if (order.driver_id !== driver.id) {
      return fail(serverErr(lang, "srv.order.photo_driver_only"), 403, "FORBIDDEN");
    }
    if (!orderNeedsPhotos(order.service_type)) {
      return fail(serverErr(lang, "srv.order.photo_not_required"), 400, "NOT_REQUIRED");
    }
    if (declaredBodyTooLarge(request.headers)) {
      return fail(serverErrForMessage(lang, "Foto terlalu besar (maks 5 MB)."), 413, "INVALID_FILE");
    }
    let form;
    try {
      form = await request.formData();
    } catch {
      return fail(serverErr(lang, "srv.order.photo_file_required"), 400, "INVALID_BODY");
    }
    const photoType = String(form.get("photo_type") ?? "").trim().toUpperCase();
    if (!ORDER_PHOTO_TYPES.includes(photoType)) {
      return fail(serverErr(lang, "srv.order.photo_type_invalid"), 400, "INVALID_PHOTO_TYPE");
    }
    const status = String(order.status || "").toUpperCase();
    const allowedStatuses = photoType === "PICKUP" ? ["ARRIVED", "IN_TRIP"] : ["IN_TRIP"];
    if (!allowedStatuses.includes(status)) {
      return fail(
        serverErr(lang, "srv.order.photo_wrong_status", {
          type: photoType === "PICKUP" ? "pesanan diambil" : "pesanan diterima",
          statuses: allowedStatuses.join(" / "),
        }),
        400,
        "WRONG_STATUS",
      );
    }
    const file = form.get("file");
    if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
      return fail(serverErr(lang, "srv.order.photo_file_required"), 400, "FILE_REQUIRED");
    }
    const preCheck = validateOrderPhotoFile({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    });
    if (!preCheck.ok) return fail(serverErrForMessage(lang, preCheck.error), 400, "INVALID_FILE");
    // Magic bytes + buang EXIF GPS (audit 12 Des 2026, pola dokumen).
    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const check = validateOrderPhotoFile({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: rawBuffer.length,
      buffer: rawBuffer,
    });
    if (!check.ok) return fail(serverErrForMessage(lang, check.error), 400, "INVALID_FILE");
    const mimeType = check.detectedMime || file.type;
    const buffer = stripImageMetadata(rawBuffer, mimeType);
    const storedName = safeFileName(file.name);
    const photo = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO tinulung_order_photos
           (order_id, driver_id, photo_type, file_name, mime_type, file_size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (order_id, photo_type) DO UPDATE SET
           driver_id = EXCLUDED.driver_id,
           file_name = EXCLUDED.file_name,
           mime_type = EXCLUDED.mime_type,
           file_size_bytes = EXCLUDED.file_size_bytes,
           updated_at = now()
         RETURNING *`,
        [id, driver.id, photoType, storedName, mimeType, buffer.length],
      );
      await saveOrderPhotoFile(client, {
        photoId: rows[0].id,
        fileName: storedName,
        mimeType,
        buffer,
      });
      return rows[0];
    });
    return ok({ photo: serializeOrderPhoto(photo, id) }, 201);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
