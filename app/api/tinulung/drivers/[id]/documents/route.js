// /api/tinulung/drivers/[id]/documents — dokumen KYC driver.
//   GET  — status dokumen milik sendiri (driver itu / admin). Mengembalikan
//          semua baris + status TERBARU per jenis + alasan penolakan bila
//          ada. Sebelumnya TIDAK ADA endpoint ini (driver tidak bisa
//          melihat status verifikasinya sendiri).
//   POST — unggah dokumen. Dua bentuk:
//     (a) multipart/form-data { doc_type, file, expires_at? } — JALUR
//         UTAMA: file biner (JPG/PNG/WebP/PDF, maks 5 MB) disimpan di
//         Postgres (backend 'db', lihat app/lib/tinulung-doc-storage.js).
//         Bukan tautan, bukan localStorage.
//     (b) JSON { doc_type, file_url, expires_at? } — KOMPAT LAMA untuk
//         dokumen era tautan eksternal; tetap diterima tapi ditandai
//         storage_backend 'external' dan halaman driver tidak lagi
//         memakainya.
//   Status awal PENDING — admin yang menyetujui/menolak PER DOKUMEN
//   (POST /admin/drivers/[id]/documents/[docId]/review). Upload ulang
//   dokumen yang ditolak membuat baris baru; status driver keseluruhan
//   diturunkan ulang (migrasi 004): upload ulang -> PENDING lagi
//   sampai disetujui.
// doc_type: KTP, SIM, STNK, FOTO_KENDARAAN, SKCK (SKCK opsional).
import { ok, fail, readJson, serializeDriverDocument, refreshDriverStatus, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { DOC_TYPES } from "../../../../../lib/tinulung-helpers.js";
import { getDriver, isAdmin } from "../../../../../lib/tinulung-auth.js";
import { query, withTransaction } from "../../../../../lib/tinulung-db.js";
import {
  validateDocumentFile,
  saveDocumentFile,
  DOCUMENT_STORAGE_BACKEND,
} from "../../../../../lib/tinulung-doc-storage.js";

async function authorize(request, id) {
  const driver = await getDriver(request);
  if (await isAdmin(request)) return { ok: true };
  if (driver && driver.id === id) return { ok: true };
  return { ok: false };
}

export async function GET(request, context) {
  const { id } = await context.params;
  const authz = await authorize(request, id);
  if (!authz.ok) {
    return fail("Hanya driver itu sendiri atau admin yang boleh melihat dokumen ini.", 403, "FORBIDDEN");
  }
  try {
    const driverRes = await query(
      "SELECT id, status FROM tinulung_drivers WHERE id = $1 LIMIT 1",
      [id],
    );
    if (!driverRes.rows.length) return fail("Driver tidak ditemukan.", 404, "NOT_FOUND");
    const { rows } = await query(
      `SELECT * FROM tinulung_driver_documents
        WHERE driver_id = $1
        ORDER BY created_at DESC`,
      [id],
    );
    const documents = rows.map((r) => serializeDriverDocument(r));
    const latest = {};
    for (const d of documents) {
      if (!latest[d.doc_type]) latest[d.doc_type] = d;
    }
    return ok({
      driver_id: id,
      driver_status: driverRes.rows[0].status,
      documents,
      latest_by_type: latest,
    });
  } catch (err) {
    return dbErrorResponse(err);
  }
}

export async function POST(request, context) {
  const { id } = await context.params;
  const authz = await authorize(request, id);
  if (!authz.ok) {
    return fail("Hanya driver itu sendiri atau admin yang boleh mengunggah dokumen.", 403, "FORBIDDEN");
  }
  const contentType = request.headers.get("content-type") || "";
  try {
    const exists = await query("SELECT id FROM tinulung_drivers WHERE id = $1 LIMIT 1", [id]);
    if (!exists.rows.length) return fail("Driver tidak ditemukan.", 404, "NOT_FOUND");

    // ---- (a) Upload file langsung (multipart) — jalur utama ----
    if (contentType.includes("multipart/form-data")) {
      let form;
      try {
        form = await request.formData();
      } catch {
        return fail("Form upload tidak terbaca.", 400, "INVALID_BODY");
      }
      const docType = String(form.get("doc_type") ?? "").trim().toUpperCase();
      if (!DOC_TYPES.includes(docType)) {
        return fail(`doc_type harus salah satu: ${DOC_TYPES.join(", ")}.`, 400, "INVALID_DOC_TYPE");
      }
      const file = form.get("file");
      if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
        return fail("File dokumen wajib dilampirkan (JPG/PNG/WebP/PDF, maks 5 MB).", 400, "FILE_REQUIRED");
      }
      const check = validateDocumentFile({
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
      });
      if (!check.ok) return fail(check.error, 400, "INVALID_FILE");
      let expiresAt = null;
      const expiresRaw = form.get("expires_at");
      if (expiresRaw) {
        const d = new Date(String(expiresRaw));
        if (Number.isNaN(d.getTime())) return fail("expires_at tidak valid (format ISO).", 400, "INVALID_DATE");
        expiresAt = d.toISOString();
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const document = await withTransaction(async (client) => {
        const { rows } = await client.query(
          `INSERT INTO tinulung_driver_documents
             (driver_id, doc_type, file_url, status, expires_at,
              file_name, mime_type, file_size_bytes, storage_backend)
           VALUES ($1,$2,NULL,'PENDING',$3,$4,$5,$6,$7)
           RETURNING *`,
          [id, docType, expiresAt, file.name, file.type, buffer.length, DOCUMENT_STORAGE_BACKEND],
        );
        await saveDocumentFile(client, {
          documentId: rows[0].id,
          fileName: file.name,
          mimeType: file.type,
          buffer,
        });
        await refreshDriverStatus(client, id);
        return rows[0];
      });
      return ok(
        {
          document: serializeDriverDocument(document),
          note: "Dokumen tersimpan di server dengan status PENDING, menunggu persetujuan admin.",
        },
        201,
      );
    }

    // ---- (b) Metadata + tautan eksternal — kompat lama ----
    const body = await readJson(request);
    const docType = String(body.doc_type ?? "").trim().toUpperCase();
    if (!DOC_TYPES.includes(docType)) {
      return fail(`doc_type harus salah satu: ${DOC_TYPES.join(", ")}.`, 400, "INVALID_DOC_TYPE");
    }
    if (!body.file_url || typeof body.file_url !== "string") {
      return fail("file_url wajib diisi (URL file yang sudah diunggah).", 400, "INVALID_BODY");
    }
    let expiresAt = null;
    if (body.expires_at) {
      const d = new Date(body.expires_at);
      if (Number.isNaN(d.getTime())) return fail("expires_at tidak valid (format ISO).", 400, "INVALID_DATE");
      expiresAt = d.toISOString();
    }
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
        note: "Dokumen diterima dengan status PENDING, menunggu persetujuan admin. (Tautan eksternal — unggah file langsung lebih disarankan.)",
      },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err);
  }
}
