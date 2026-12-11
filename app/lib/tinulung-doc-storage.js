// Storage file dokumen driver Tinulung — interface + backend aktif.
//
// BACKEND AKTIF: 'db' — isi file disimpan sebagai bytea di tabel
// tinulung_driver_document_files (Postgres VPS yang sama). Alasan:
//   * Jalan di Vercel (serverless, tanpa disk) + VPS tanpa layanan
//     atau kredensial eksternal apa pun — tidak ada S3/Blob/VPS-upload
//     yang harus dipasang dulu.
//   * Akses tetap privat: file HANYA dibaca lewat route
//     /api/tinulung/drivers/[id]/documents/[docId]/file yang memeriksa
//     sesi (driver pemilik atau admin). Tidak ada URL publik, tidak
//     ada tautan yang bisa ditebak.
//   * Skala cukup: dokumen KYC sedikit (maks 5 per driver, maks
//     5 MB per file) — bytea tidak membebani DB secara berarti.
//     Bila suatu hari volume membesar, pindah backend tanpa mengubah
//     route: tambah backend baru di sini + isi storage_backend /
//     storage_key di tinulung_driver_documents.
//
// BACKEND MASA DEPAN (belum ada — interface disiapkan):
//   * 's3' / object storage: butuh kredensial (endpoint, bucket, key)
//     — belum ada; JANGAN hardcode; isi lewat env saat diputuskan.
//   * 'vps': upload file ke disk VPS lewat endpoint internal VPS —
//     butuh layanan penerima di VPS yang belum ada.
//   Sampai salah satunya diputuskan + kredensial/layanan tersedia,
//   backend 'db' adalah satu-satunya yang dipakai; route upload
//   menolak backend lain dengan 503.
//
// Aturan file: JPG/PNG/WebP/PDF, maks 5 MB per file. Nama file
// dibersihkan (tanpa path) sebelum disimpan/dikirim ke header.
import { query } from "./tinulung-db.js";

export const DOCUMENT_STORAGE_BACKEND = "db";
export const MAX_DOCUMENT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_DOCUMENT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];
export const ALLOWED_DOCUMENT_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "pdf"];

// Validasi file sebelum disimpan. Mengembalikan { ok: true } atau
// { ok: false, error } (pesan Indonesia, siap dikirim ke klien).
export function validateDocumentFile({ fileName, mimeType, sizeBytes }) {
  const name = String(fileName || "").trim();
  if (!name) return { ok: false, error: "Nama file wajib diisi." };
  const ext = name.split(".").pop()?.toLowerCase();
  if (!ext || !ALLOWED_DOCUMENT_EXTENSIONS.includes(ext)) {
    return {
      ok: false,
      error: "Jenis file tidak didukung. Pakai JPG, PNG, WebP, atau PDF.",
    };
  }
  if (!ALLOWED_DOCUMENT_MIME_TYPES.includes(mimeType)) {
    return {
      ok: false,
      error: "Jenis file tidak didukung. Pakai JPG, PNG, WebP, atau PDF.",
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: "File kosong / tidak terbaca." };
  }
  if (sizeBytes > MAX_DOCUMENT_FILE_BYTES) {
    return {
      ok: false,
      error: `File terlalu besar (maks ${MAX_DOCUMENT_FILE_BYTES / (1024 * 1024)} MB).`,
    };
  }
  return { ok: true };
}

// Nama file aman untuk disimpan + dikirim di header Content-Disposition:
// buang path, buang karakter kontrol/quote.
export function safeFileName(name) {
  const base = String(name || "dokumen")
    .split(/[\\/]/)
    .pop()
    .replace(/["\r\n]/g, "")
    .trim();
  return base || "dokumen";
}

// Simpan isi file (backend 'db'). client = klien transaksi pg (dipakai
// route upload di dalam transaksi yang sama dengan INSERT dokumen).
// Upsert per document_id: upload ulang menimpa file lama.
export async function saveDocumentFile(client, { documentId, fileName, mimeType, buffer }) {
  const q = (text, params) => client.query(text, params);
  const { rows } = await q(
    `INSERT INTO tinulung_driver_document_files
       (document_id, file_name, mime_type, file_size_bytes, data)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (document_id) DO UPDATE SET
       file_name = EXCLUDED.file_name,
       mime_type = EXCLUDED.mime_type,
       file_size_bytes = EXCLUDED.file_size_bytes,
       data = EXCLUDED.data,
       created_at = now()
     RETURNING document_id, file_name, mime_type, file_size_bytes, created_at`,
    [documentId, safeFileName(fileName), mimeType, buffer.length, buffer],
  );
  return rows[0];
}

// Baca isi file (backend 'db'). null = tidak ada file tersimpan untuk
// dokumen ini (mis. dokumen era tautan eksternal).
export async function getDocumentFile(documentId) {
  const { rows } = await query(
    `SELECT document_id, file_name, mime_type, file_size_bytes, data, created_at
       FROM tinulung_driver_document_files
      WHERE document_id = $1 LIMIT 1`,
    [documentId],
  );
  return rows[0] ?? null;
}

export async function deleteDocumentFile(client, documentId) {
  const q = (text, params) => client.query(text, params);
  await q("DELETE FROM tinulung_driver_document_files WHERE document_id = $1", [
    documentId,
  ]);
}

// ---------- Foto bukti order (migrasi 018) ----------
// Foto PICKUP/DELIVERY layanan antar/belanja/makanan: HARUS gambar
// (JPG/PNG/WebP, maks 5 MB) — PDF tidak masuk akal untuk foto bukti.
export const ALLOWED_ORDER_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];
export const ALLOWED_ORDER_PHOTO_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];

export function validateOrderPhotoFile({ fileName, mimeType, sizeBytes }) {
  const name = String(fileName || "").trim();
  if (!name) return { ok: false, error: "Nama file wajib diisi." };
  const ext = name.split(".").pop()?.toLowerCase();
  if (!ext || !ALLOWED_ORDER_PHOTO_EXTENSIONS.includes(ext)) {
    return {
      ok: false,
      error: "Foto harus JPG, PNG, atau WebP.",
    };
  }
  if (!ALLOWED_ORDER_PHOTO_MIME_TYPES.includes(mimeType)) {
    return {
      ok: false,
      error: "Foto harus JPG, PNG, atau WebP.",
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: "File kosong / tidak terbaca." };
  }
  if (sizeBytes > MAX_DOCUMENT_FILE_BYTES) {
    return {
      ok: false,
      error: `Foto terlalu besar (maks ${MAX_DOCUMENT_FILE_BYTES / (1024 * 1024)} MB).`,
    };
  }
  return { ok: true };
}

// Simpan isi foto bukti (backend 'db'). client = klien transaksi pg.
// Upsert per photo_id: upload ulang menimpa foto lama.
export async function saveOrderPhotoFile(client, { photoId, fileName, mimeType, buffer }) {
  const q = (text, params) => client.query(text, params);
  const { rows } = await q(
    `INSERT INTO tinulung_order_photo_files
       (photo_id, file_name, mime_type, file_size_bytes, data)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (photo_id) DO UPDATE SET
       file_name = EXCLUDED.file_name,
       mime_type = EXCLUDED.mime_type,
       file_size_bytes = EXCLUDED.file_size_bytes,
       data = EXCLUDED.data,
       created_at = now()
     RETURNING photo_id, file_name, mime_type, file_size_bytes, created_at`,
    [photoId, safeFileName(fileName), mimeType, buffer.length, buffer],
  );
  return rows[0];
}

// Baca isi foto bukti (backend 'db'). null = tidak ada file tersimpan.
export async function getOrderPhotoFile(photoId) {
  const { rows } = await query(
    `SELECT photo_id, file_name, mime_type, file_size_bytes, data, created_at
       FROM tinulung_order_photo_files
      WHERE photo_id = $1 LIMIT 1`,
    [photoId],
  );
  return rows[0] ?? null;
}

// ---------- Lampiran chat driver–penumpang (migrasi 020) ----------
// Aturan file SAMA seperti dokumen driver: gambar JPG/PNG/WebP +
// dokumen PDF, maks 5 MB (validator dokumen dipakai ulang —
// DOC/DOCX tidak didukung validator itu, jadi tidak diterima).
// Satu lampiran per pesan; pesan boleh hanya lampiran (tanpa teks).
export const ALLOWED_CHAT_ATTACHMENT_MIME_TYPES = ALLOWED_DOCUMENT_MIME_TYPES;
export const ALLOWED_CHAT_ATTACHMENT_EXTENSIONS = ALLOWED_DOCUMENT_EXTENSIONS;

export function validateChatAttachmentFile({ fileName, mimeType, sizeBytes }) {
  return validateDocumentFile({ fileName, mimeType, sizeBytes });
}

// Simpan isi lampiran chat (backend 'db'). client = klien transaksi pg.
export async function saveChatAttachmentFile(client, { messageId, fileName, mimeType, buffer }) {
  const q = (text, params) => client.query(text, params);
  const { rows } = await q(
    `INSERT INTO tinulung_chat_attachment_files
       (message_id, file_name, mime_type, file_size_bytes, data)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING message_id, file_name, mime_type, file_size_bytes, created_at`,
    [messageId, safeFileName(fileName), mimeType, buffer.length, buffer],
  );
  return rows[0];
}

// Baca isi lampiran chat (backend 'db'). null = pesan tanpa lampiran.
export async function getChatAttachmentFile(messageId) {
  const { rows } = await query(
    `SELECT message_id, file_name, mime_type, file_size_bytes, data, created_at
       FROM tinulung_chat_attachment_files
      WHERE message_id = $1 LIMIT 1`,
    [messageId],
  );
  return rows[0] ?? null;
}

// ---------- Foto outlet merchant (migrasi 034) ----------
// Foto warung T Merchant: aturan file sama seperti foto bukti order
// (JPG/PNG/WebP, maks 5 MB — validator foto order dipakai ulang).
// Dibaca lewat GET /api/tinulung/food/merchants/[id]/photo: publik
// hanya bila merchant APPROVED + aktif, selain itu pemilik/admin.
export function validateMerchantPhotoFile({ fileName, mimeType, sizeBytes }) {
  const check = validateOrderPhotoFile({ fileName, mimeType, sizeBytes });
  if (check.ok) return check;
  return {
    ...check,
    code:
      Number.isFinite(sizeBytes) && sizeBytes > MAX_DOCUMENT_FILE_BYTES
        ? "PHOTO_TOO_BIG"
        : "PHOTO_INVALID",
  };
}

// Simpan isi foto outlet (backend 'db'). client = klien transaksi pg.
// Upsert per merchant_id: unggah ulang menimpa foto lama.
export async function saveMerchantPhotoFile(client, { merchantId, fileName, mimeType, buffer }) {
  const q = (text, params) => client.query(text, params);
  const { rows } = await q(
    `INSERT INTO tinulung_food_merchant_photo_files
       (merchant_id, file_name, mime_type, file_size_bytes, data)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (merchant_id) DO UPDATE SET
       file_name = EXCLUDED.file_name,
       mime_type = EXCLUDED.mime_type,
       file_size_bytes = EXCLUDED.file_size_bytes,
       data = EXCLUDED.data,
       created_at = now()
     RETURNING merchant_id, file_name, mime_type, file_size_bytes, created_at`,
    [merchantId, safeFileName(fileName), mimeType, buffer.length, buffer],
  );
  return rows[0];
}

// Baca isi foto outlet (backend 'db'). null = merchant belum punya foto.
export async function getMerchantPhotoFile(merchantId) {
  const { rows } = await query(
    `SELECT merchant_id, file_name, mime_type, file_size_bytes, data, created_at
       FROM tinulung_food_merchant_photo_files
      WHERE merchant_id = $1 LIMIT 1`,
    [merchantId],
  );
  return rows[0] ?? null;
}
