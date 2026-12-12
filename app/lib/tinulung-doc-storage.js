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
// Aturan file: JPG/PNG/WebP/PDF, maks 5 MB per file; bila buffer
// diberikan validator juga memeriksa magic bytes isi file (klaim
// ekstensi/MIME klien saja tidak dipercaya). Nama file
// dibersihkan (tanpa path) sebelum disimpan/dikirim ke header.
import { query } from "./tinulung-db.js";

export const DOCUMENT_STORAGE_BACKEND = "db";
export const MAX_DOCUMENT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

// Batas ukuran BODY multipart satu unggahan foto (perbaikan bug
// T-Merchant 12 Des 2026): file maks 5 MB + kelonggaran field teks
// dan pembatas multipart. Route memeriksa Content-Length terhadap
// batas ini SEBELUM request.formData() membaca/mem-parse seluruh
// body, dan memeriksa foto.size (metadata part) sebelum
// foto.arrayBuffer() menyalin isi file ke buffer baru — sejauh
// platform (Next/Vercel) memungkinkan, unggahan raksasa ditolak
// tanpa pernah dibaca penuh. Content-Length yang hilang/tidak sah
// tidak menolak apa pun di sini (chunked tetap jalan); pemeriksaan
// foto.size sesudah parse tetap menjadi penjaga ukuran file.
export const MAX_PHOTO_UPLOAD_BODY_BYTES =
  MAX_DOCUMENT_FILE_BYTES + 256 * 1024;

export function declaredBodyTooLarge(headers, maxBytes = MAX_PHOTO_UPLOAD_BODY_BYTES) {
  const raw =
    headers && typeof headers.get === "function"
      ? headers.get("content-length")
      : headers?.["content-length"];
  if (raw == null || raw === "") return false;
  const declared = Number(raw);
  return Number.isFinite(declared) && declared > maxBytes;
}
export const ALLOWED_DOCUMENT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];
export const ALLOWED_DOCUMENT_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "pdf"];

// Deteksi jenis file dari magic bytes isi (bukan klaim ekstensi/
// MIME klien yang bisa dipalsukan, mis. HTML/SVG diganti nama .jpg).
// buffer: Buffer/Uint8Array/ArrayBuffer. null = tidak dikenal/kurang
// panjang. Hanya format yang memang diterima validator di bawah.
const EXTENSION_MIME_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};

export function detectFileMimeType(buffer) {
  if (!buffer) return null;
  const bytes =
    buffer instanceof Uint8Array
      ? buffer
      : buffer instanceof ArrayBuffer
        ? new Uint8Array(buffer)
        : null;
  if (!bytes || bytes.length < 3) return null;
  const startsWith = (sig, offset = 0) =>
    sig.every((b, i) => bytes[offset + i] === b);
  const ascii = (text, offset = 0) =>
    startsWith([...text].map((c) => c.charCodeAt(0)), offset);
  // JPEG: FF D8 FF
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  ) {
    return "image/png";
  }
  // WebP: "RIFF" + 4 byte ukuran + "WEBP"
  if (bytes.length >= 12 && ascii("RIFF") && ascii("WEBP", 8)) {
    return "image/webp";
  }
  // PDF: "%PDF-"
  if (bytes.length >= 5 && ascii("%PDF-")) return "application/pdf";
  return null;
}

// Inti validasi bersama dokumen/foto: ekstensi + MIME klaim + ukuran,
// dan bila buffer diberikan, isi file WAJIB cocok dengan klaim
// (ekstensi, MIME klaim, dan magic bytes harus jenis yang sama).
// Tanpa buffer perilaku lama dipertahankan (pemanggil lama yang
// belum membaca isi file), detectedMime = null. Dengan buffer,
// detectedMime = hasil deteksi isi — simpan MIME ini, bukan klaim.
function validateFileCore({
  fileName,
  mimeType,
  sizeBytes,
  buffer,
  allowedExtensions,
  allowedMimeTypes,
  invalidError,
  emptyError,
  tooBigError,
}) {
  const name = String(fileName || "").trim();
  if (!name) return { ok: false, error: "Nama file wajib diisi.", detectedMime: null };
  const ext = name.split(".").pop()?.toLowerCase();
  if (!ext || !allowedExtensions.includes(ext)) {
    return { ok: false, error: invalidError, detectedMime: null };
  }
  if (!allowedMimeTypes.includes(mimeType)) {
    return { ok: false, error: invalidError, detectedMime: null };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: emptyError, detectedMime: null };
  }
  if (sizeBytes > MAX_DOCUMENT_FILE_BYTES) {
    return { ok: false, error: tooBigError, detectedMime: null };
  }
  if (buffer != null) {
    const detectedMime = detectFileMimeType(buffer);
    if (
      !detectedMime ||
      detectedMime !== mimeType ||
      EXTENSION_MIME_TYPES[ext] !== detectedMime ||
      !allowedMimeTypes.includes(detectedMime)
    ) {
      return { ok: false, error: invalidError, detectedMime };
    }
    return { ok: true, detectedMime };
  }
  return { ok: true, detectedMime: null };
}

// Validasi file sebelum disimpan. Mengembalikan { ok: true,
// detectedMime } atau { ok: false, error, detectedMime } (pesan
// Indonesia, siap dikirim ke klien). buffer opsional: bila ada, isi
// file diperiksa magic bytes-nya (JPG/PNG/WebP/PDF).
export function validateDocumentFile({ fileName, mimeType, sizeBytes, buffer }) {
  return validateFileCore({
    fileName,
    mimeType,
    sizeBytes,
    buffer,
    allowedExtensions: ALLOWED_DOCUMENT_EXTENSIONS,
    allowedMimeTypes: ALLOWED_DOCUMENT_MIME_TYPES,
    invalidError: "Jenis file tidak didukung. Pakai JPG, PNG, WebP, atau PDF.",
    emptyError: "File kosong / tidak terbaca.",
    tooBigError: `File terlalu besar (maks ${MAX_DOCUMENT_FILE_BYTES / (1024 * 1024)} MB).`,
  });
}

// Buang metadata gambar (EXIF GPS kamera, teks PNG, chunk EXIF WebP)
// TANPA mengubah piksel (audit 12 Des 2026): foto KTP/wajah/bukti
// dari HP membawa koordinat GPS rumah driver — tidak boleh tersimpan
// dan diteruskan ke penumpang/admin apa adanya. JPEG: buang segmen
// APP1 (Exif/XMP) + COM sebelum SOS. PNG: buang eXIf/tEXt/iTXt/zTXt/
// tIME. WebP: buang chunk EXIF/XMP + perbaiki ukuran RIFF + flag VP8X.
// Format lain / struktur tak dikenal: kembalikan apa adanya.
export function stripImageMetadata(buffer, mimeType) {
  const bytes = buffer instanceof Uint8Array ? buffer : null;
  if (!bytes || bytes.length < 8) return buffer;
  try {
    if (mimeType === "image/jpeg") return stripJpeg(bytes) ?? buffer;
    if (mimeType === "image/png") return stripPng(bytes) ?? buffer;
    if (mimeType === "image/webp") return stripWebp(bytes) ?? buffer;
  } catch { return buffer; }
  return buffer;
}
function concatBytes(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return Buffer.from(out);
}
function stripJpeg(b) {
  if (!(b[0] === 0xff && b[1] === 0xd8)) return null;
  const parts = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xda) { parts.push(b.subarray(i)); return concatBytes(parts); } // SOS: sisa apa adanya
    if (marker === 0xd9) { parts.push(b.subarray(i, i + 2)); return concatBytes(parts); }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) return null;
    const isApp1 = marker === 0xe1; // Exif / XMP
    const isCom = marker === 0xfe;
    if (!isApp1 && !isCom) parts.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return null;
}
function stripPng(b) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((v, i) => b[i] === v)) return null;
  const drop = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);
  const parts = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    if (i + 12 + len > b.length) return null;
    if (!drop.has(type)) parts.push(b.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === "IEND") return concatBytes(parts);
  }
  return null;
}
function stripWebp(b) {
  const ascii = (o, n) => String.fromCharCode(...b.subarray(o, o + n));
  if (b.length < 12 || ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WEBP") return null;
  const parts = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(i, 4);
    const len = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
    const padded = len + (len % 2);
    if (i + 8 + padded > b.length) return null;
    if (type !== "EXIF" && type !== "XMP ") {
      const chunk = Uint8Array.from(b.subarray(i, i + 8 + padded));
      if (type === "VP8X" && chunk.length > 8) chunk[8] &= ~0x0c; // matikan flag EXIF/XMP
      parts.push(chunk);
    }
    i += 8 + padded;
  }
  const body = concatBytes(parts);
  const head = new Uint8Array(12);
  head.set(b.subarray(0, 12));
  const riffSize = 4 + body.length;
  head[4] = riffSize & 0xff; head[5] = (riffSize >> 8) & 0xff;
  head[6] = (riffSize >> 16) & 0xff; head[7] = (riffSize >> 24) & 0xff;
  return concatBytes([head, body]);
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

export function validateOrderPhotoFile({ fileName, mimeType, sizeBytes, buffer }) {
  return validateFileCore({
    fileName,
    mimeType,
    sizeBytes,
    buffer,
    allowedExtensions: ALLOWED_ORDER_PHOTO_EXTENSIONS,
    allowedMimeTypes: ALLOWED_ORDER_PHOTO_MIME_TYPES,
    invalidError: "Foto harus JPG, PNG, atau WebP.",
    emptyError: "File kosong / tidak terbaca.",
    tooBigError: `Foto terlalu besar (maks ${MAX_DOCUMENT_FILE_BYTES / (1024 * 1024)} MB).`,
  });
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

export function validateChatAttachmentFile({ fileName, mimeType, sizeBytes, buffer }) {
  return validateDocumentFile({ fileName, mimeType, sizeBytes, buffer });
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
export function validateMerchantPhotoFile({ fileName, mimeType, sizeBytes, buffer }) {
  const check = validateOrderPhotoFile({ fileName, mimeType, sizeBytes, buffer });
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
