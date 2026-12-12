// /api/tinulung/drivers/[id]/documents — dokumen KYC driver.
//   GET  — status dokumen milik sendiri (driver itu / admin). Mengembalikan
//          semua baris + status TERBARU per jenis + alasan penolakan bila
//          ada. Sebelumnya TIDAK ADA endpoint ini (driver tidak bisa
//          melihat status verifikasinya sendiri).
//   POST — unggah dokumen:
//     (a) multipart/form-data { doc_type, file, expires_at } — SATU-
//         SATUNYA jalur driver: file biner (JPG/PNG/WebP/PDF, maks
//         5 MB) disimpan di Postgres (backend 'db'). SIM/STNK WAJIB
//         expires_at (tanggal kedaluwarsa, tidak boleh lampau; audit
//         11) — tanpa tanggal / tanggal lampau ditolak 400.
//     (b) JSON { doc_type, file_url } DIMATIKAN untuk driver (audit
//         12): tautan eksternal tidak bisa diverifikasi isinya dan
//         bisa menunjuk file apa pun. Hanya admin yang masih bisa
//         memakainya; baris lama 'external' tetap bisa DILIHAT admin
//         (GET di sini + /admin/drivers/[id]/documents + route /file).
//   Status awal PENDING — admin yang menyetujui/menolak PER DOKUMEN
//   (POST /admin/drivers/[id]/documents/[docId]/review). Upload ulang
//   dokumen yang ditolak membuat baris baru; status driver keseluruhan
//   diturunkan ulang (migrasi 004): upload ulang -> PENDING lagi
//   sampai disetujui.
// doc_type: KTP, SIM, STNK, FOTO_KENDARAAN, FOTO_WAJAH, SKCK (SKCK opsional).
import { ok, fail, readJson, serializeDriverDocument, refreshDriverStatus, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr, serverErrForMessage } from "../../../../../lib/i18n/server-errors";
import { DOC_TYPES } from "../../../../../lib/tinulung-helpers.js";
import { getSessionUser } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import { validateDocExpiry } from "../../../../../lib/tinulung-doc-expiry.js";
import {
  validateDocumentFile,
  saveDocumentFile,
  DOCUMENT_STORAGE_BACKEND,
  declaredBodyTooLarge,
  stripImageMetadata,
  safeFileName,
} from "../../../../../lib/tinulung-doc-storage.js";

async function authorize(request, id, lang) {
  // Satu query sesi saja: getDriver()+isAdmin() lama menembak query
  // sesi dua kali berurutan di setiap muatan Dokumen (skeleton ±3
  // detik kunjungan pertama, video 12 Des 2026 putaran 3).
  const user = await getSessionUser(request);
  if (user && user.role === "ADMIN") return { ok: true, role: "ADMIN" };
  if (user && user.role === "DRIVER" && user.driver_id === id) return { ok: true, role: "DRIVER" };
  return { ok: false };
}

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  const authz = await authorize(request, id, lang);
  if (!authz.ok) {
    return fail(serverErr(lang, "srv.driver.docs_forbidden_view"), 403, "FORBIDDEN");
  }
  try {
    // Paralel + kolom eksplisit (tanpa storage_key): dua round-trip
    // berurutan ke VPS terasa di kunjungan pertama Dokumen.
    const [driverRes, { rows }] = await Promise.all([
      query(
        "SELECT id, status, status_reason, driver_code, name FROM tinulung_drivers WHERE id = $1 LIMIT 1",
        [id],
      ),
      query(
        `SELECT id, driver_id, doc_type, file_url, status, reviewed_by,
                reviewed_at, expires_at, expiry_grace_until, created_at, updated_at,
                rejection_reason, file_name, mime_type, file_size_bytes,
                storage_backend
           FROM tinulung_driver_documents
          WHERE driver_id = $1
          ORDER BY created_at DESC`,
        [id],
      ),
    ]);
    if (!driverRes.rows.length) return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");
    const documents = rows.map((r) => serializeDriverDocument(r));
    const latest = {};
    for (const d of documents) {
      if (!latest[d.doc_type]) latest[d.doc_type] = d;
    }
    return ok({
      driver_id: id,
      driver_status: driverRes.rows[0].status,
      // Alasan admin REJECTED/SUSPENDED (migrasi 051) + identitas
      // tampil untuk jalan banding CS (mailto TL-xxxx + nama) —
      // hanya pemilik/admin yang lolos authorize di atas.
      driver_status_reason:
        driverRes.rows[0].status === "REJECTED" || driverRes.rows[0].status === "SUSPENDED"
          ? (driverRes.rows[0].status_reason ?? null)
          : null,
      driver_code: driverRes.rows[0].driver_code ?? null,
      driver_name: driverRes.rows[0].name ?? null,
      documents,
      latest_by_type: latest,
    });
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}

export async function POST(request, context) {
  const lang = await getServerLang();
  const { id } = await context.params;
  const authz = await authorize(request, id, lang);
  if (!authz.ok) {
    return fail(serverErr(lang, "srv.driver.docs_forbidden_upload"), 403, "FORBIDDEN");
  }
  const contentType = request.headers.get("content-type") || "";
  try {
    const exists = await query("SELECT id FROM tinulung_drivers WHERE id = $1 LIMIT 1", [id]);
    if (!exists.rows.length) return fail(serverErr(lang, "srv.driver.not_found"), 404, "NOT_FOUND");

    // ---- (a) Upload file langsung (multipart) — jalur utama ----
    if (contentType.includes("multipart/form-data")) {
      if (declaredBodyTooLarge(request.headers)) {
        return fail(serverErrForMessage(lang, "File terlalu besar (maks 5 MB)."), 413, "INVALID_FILE");
      }
      let form;
      try {
        form = await request.formData();
      } catch {
        return fail(serverErr(lang, "srv.driver.upload_form_invalid"), 400, "INVALID_BODY");
      }
      const docType = String(form.get("doc_type") ?? "").trim().toUpperCase();
      if (!DOC_TYPES.includes(docType)) {
        return fail(serverErr(lang, "srv.driver.doc_type_invalid", { types: DOC_TYPES.join(", ") }), 400, "INVALID_DOC_TYPE");
      }
      const file = form.get("file");
      if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
        return fail(serverErr(lang, "srv.driver.file_required"), 400, "FILE_REQUIRED");
      }
      const preCheck = validateDocumentFile({
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
      });
      if (!preCheck.ok) return fail(serverErrForMessage(lang, preCheck.error), 400, "INVALID_FILE");
      const expiry = validateDocExpiry(docType, form.get("expires_at"));
      if (!expiry.ok) {
        const key =
          expiry.code === "EXPIRY_REQUIRED"
            ? "srv.driver.expires_required"
            : expiry.code === "EXPIRY_PAST"
              ? "srv.driver.expires_past"
              : "srv.driver.expires_invalid";
        return fail(serverErr(lang, key), 400, expiry.code);
      }
      const expiresAt = expiry.expiresAt;
      // Isi file WAJIB cocok klaim (magic bytes) — audit 12 Des 2026:
      // validator dulu dipanggil tanpa buffer sehingga HTML/SVG yang
      // diganti nama .jpg lolos. Metadata EXIF (GPS) dibuang, nama
      // dibersihkan, MIME yang disimpan hasil deteksi isi.
      const rawBuffer = Buffer.from(await file.arrayBuffer());
      const check = validateDocumentFile({
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: rawBuffer.length,
        buffer: rawBuffer,
      });
      if (!check.ok) return fail(serverErrForMessage(lang, check.error), 400, "INVALID_FILE");
      const mimeType = check.detectedMime || file.type;
      const buffer = stripImageMetadata(rawBuffer, mimeType);
      const storedName = safeFileName(file.name);
      const document = await withTransaction(async (client) => {
        const { rows } = await client.query(
          `INSERT INTO tinulung_driver_documents
             (driver_id, doc_type, file_url, status, expires_at,
              file_name, mime_type, file_size_bytes, storage_backend)
           VALUES ($1,$2,NULL,'PENDING',$3,$4,$5,$6,$7)
           RETURNING *`,
          [id, docType, expiresAt, storedName, mimeType, buffer.length, DOCUMENT_STORAGE_BACKEND],
        );
        await saveDocumentFile(client, {
          documentId: rows[0].id,
          fileName: storedName,
          mimeType,
          buffer,
        });
        await refreshDriverStatus(client, id);
        return rows[0];
      });
      return ok(
        {
          document: serializeDriverDocument(document),
          note: serverErr(lang, "srv.driver.doc_saved_note"),
        },
        201,
      );
    }

    // ---- (b) Metadata + tautan eksternal — DIMATIKAN untuk driver ----
    if (authz.role !== "ADMIN") {
      return fail(serverErr(lang, "srv.driver.doc_file_upload_required"), 400, "DOC_FILE_UPLOAD_REQUIRED");
    }
    const body = await readJson(request);
    const docType = String(body.doc_type ?? "").trim().toUpperCase();
    if (!DOC_TYPES.includes(docType)) {
      return fail(serverErr(lang, "srv.driver.doc_type_invalid", { types: DOC_TYPES.join(", ") }), 400, "INVALID_DOC_TYPE");
    }
    if (!body.file_url || typeof body.file_url !== "string") {
      return fail(serverErr(lang, "srv.driver.file_url_required"), 400, "INVALID_BODY");
    }
    const expiry = validateDocExpiry(docType, body.expires_at);
    if (!expiry.ok) {
      const key =
        expiry.code === "EXPIRY_REQUIRED"
          ? "srv.driver.expires_required"
          : expiry.code === "EXPIRY_PAST"
            ? "srv.driver.expires_past"
            : "srv.driver.expires_invalid";
      return fail(serverErr(lang, key), 400, expiry.code);
    }
    const expiresAt = expiry.expiresAt;
    const document = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO tinulung_driver_documents
           (driver_id, doc_type, file_url, status, expires_at, storage_backend)
         VALUES ($1,$2,$3,'PENDING',$4,'external')
         RETURNING *`,
        [id, docType, body.file_url, expiresAt],
      );
      await refreshDriverStatus(client, id);
      return rows[0];
    });
    return ok(
      {
        document: serializeDriverDocument(document),
        note: serverErr(lang, "srv.driver.doc_received_note"),
      },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
