// POST /api/tinulung/drivers/[id]/documents — upload metadata dokumen KYC.
// Hanya driver itu sendiri (header x-tinulung-driver) atau admin.
// Yang disimpan di sini metadata saja (file_url, doc_type, expires_at);
// upload file biner-nya dilakukan klien ke storage lalu file_url dikirim.
// Status awal PENDING — admin yang menyetujui/menolak per dokumen.
// doc_type: KTP, SIM, STNK, FOTO_KENDARAAN, SKCK.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getDriver, isAdmin } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";

const DOC_TYPES = ["KTP", "SIM", "STNK", "FOTO_KENDARAAN", "SKCK"];

export async function POST(request, context) {
  const { id } = await context.params;
  const driver = getDriver(request);
  if (!isAdmin(request) && (!driver || driver.id !== id)) {
    return fail("Hanya driver itu sendiri atau admin yang boleh mengunggah dokumen.", 403, "FORBIDDEN");
  }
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
  try {
    const exists = await query("SELECT id FROM tinulung_drivers WHERE id = $1 LIMIT 1", [id]);
    if (!exists.rows.length) return fail("Driver tidak ditemukan.", 404, "NOT_FOUND");
    const { rows } = await query(
      `INSERT INTO tinulung_driver_documents
         (driver_id, doc_type, file_url, status, expires_at)
       VALUES ($1,$2,$3,'PENDING',$4)
       RETURNING *`,
      [id, docType, body.file_url, expiresAt],
    );
    return ok(
      { document: rows[0], note: "Dokumen diterima dengan status PENDING, menunggu persetujuan admin." },
      201,
    );
  } catch (err) {
    return dbErrorResponse(err);
  }
}
