// GET /api/tinulung/drivers/[id]/documents/[docId]/file — unduh file
// dokumen driver. BUKAN URL publik: hanya driver pemilik dokumen itu
// atau admin (sesi backend). File tersimpan sebagai bytea di Postgres
// (backend 'db') dikirim langsung dengan Content-Type aslinya;
// dokumen era tautan eksternal (storage_backend 'external' + file_url)
// dialihkan (302) ke tautan itu — tetap hanya setelah pemeriksaan
// sesi di route ini. Tidak ada daftar file, tidak ada tebakan id:
// docId harus milik driver [id] (404 bila tidak cocok).
import { fail, dbErrorResponse } from "../../../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../../../lib/i18n/server";
import { serverErr } from "../../../../../../../lib/i18n/server-errors";
import { getDriver, getSessionUser, isAdmin } from "../../../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../../../lib/tinulung-db.js";
import { getDocumentFile, safeFileName } from "../../../../../../../lib/tinulung-doc-storage.js";
import { makeThumbnail, thumbWidthParam } from "../../../../../../../lib/tinulung-thumb.js";

export async function GET(request, context) {
  const lang = await getServerLang();
  const { id, docId } = await context.params;
  const driver = await getDriver(request);
  const admin = await isAdmin(request);
  // Pelanggan pemilik order yang ditugaskan ke driver ini boleh mengunduh
  // foto wajah driver (identifikasi di titik jemput, Andrea 11 Des 09:53
  // WIB) — HANYA dokumen FOTO_WAJAH yang APPROVED, dan hanya selama
  // order miliknya dengan driver itu MASIH AKTIF (ASSIGNED/ARRIVED/
  // IN_TRIP, inspeksi #38): order lama yang sudah selesai/batal tidak
  // lagi membuka foto wajah. Pemilik dokumen + admin tetap boleh.
  // Pemeriksaan jenis + status dokumen dilakukan setelah baris dokumen
  // dibaca di bawah.
  let customerAllowed = false;
  if (!admin && (!driver || driver.id !== id)) {
    const user = await getSessionUser(request);
    if (user?.role === "CUSTOMER") {
      const { rows } = await query(
        `SELECT 1 FROM tinulung_orders
          WHERE driver_id = $1 AND customer_id = $2
            AND status IN ('ASSIGNED', 'ARRIVED', 'IN_TRIP') LIMIT 1`,
        [id, user.id]
      );
      customerAllowed = rows.length > 0;
    }
    if (!customerAllowed) {
      return fail(serverErr(lang, "srv.driver.docs_forbidden_download"), 403, "FORBIDDEN");
    }
  }
  try {
    const { rows } = await query(
      `SELECT id, driver_id, doc_type, status, file_url, storage_backend, file_name, mime_type
         FROM tinulung_driver_documents
        WHERE id = $1 AND driver_id = $2 LIMIT 1`,
      [docId, id],
    );
    const doc = rows[0];
    if (!doc) return fail(serverErr(lang, "srv.driver.doc_not_found"), 404, "NOT_FOUND");
    if (customerAllowed && (doc.doc_type !== "FOTO_WAJAH" || doc.status !== "APPROVED")) {
      return fail(serverErr(lang, "srv.driver.docs_forbidden_download"), 403, "FORBIDDEN");
    }

    if (doc.storage_backend === "db") {
      const stored = await getDocumentFile(docId);
      if (!stored) return fail(serverErr(lang, "srv.driver.doc_file_missing"), 404, "FILE_NOT_FOUND");
      // ?thumb=<lebar>: versi kecil untuk thumbnail/avatar (performa
      // 12 Des 2026); gagal membuat thumbnail = berkas asli.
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
          // Cache HANYA di browser pemilik (private), 5 menit:
          // thumbnail Dokumen/avatar tidak diunduh ulang penuh tiap
          // kunjungan (bug video 12 Des 2026: Dokumen lambat), tapi
          // tidak pernah masuk cache CDN/proxy bersama.
          "Cache-Control": "private, max-age=86400, immutable",
        },
      });
    }

    // Era tautan eksternal: teruskan ke URL yang tersimpan (sesi sudah
    // diperiksa di atas). Bila tidak ada file_url, tidak ada yang bisa
    // dikirim.
    if (doc.file_url) {
      return Response.redirect(doc.file_url, 302);
    }
    return fail(serverErr(lang, "srv.driver.doc_file_missing"), 404, "FILE_NOT_FOUND");
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
