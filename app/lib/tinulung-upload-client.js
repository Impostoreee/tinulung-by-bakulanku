// Persiapan unggahan di klien (audit driver 12 Des 2026):
// - Foto HEIC/HEIF dari iPhone dulu ditolak server ("Jenis file
//   tidak didukung") padahal itu format kamera bawaan — driver
//   buntu. Sekarang dikonversi ke JPEG di browser (Safari bisa
//   mendekode HEIC; canvas juga membuang EXIF GPS).
// - Foto >5 MB dikecilkan otomatis (sisi terpanjang 2048 px, JPEG)
//   bukan ditolak mentah — kamera HP modern rutin >5 MB.
// - fetch multipart punya timeout 60 detik: unggahan menggantung
//   di jaringan buruk tidak mengunci tombol selamanya.
// Server tetap menegakkan magic bytes + batas 5 MB; helper ini
// hanya membuat file yang sah lebih mudah terkirim.
export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
export const UPLOAD_MAX_DIMENSION = 2048;

export function fileExtension(name) {
  return String(name || "").split(".").pop()?.toLowerCase() || "";
}

export function isHeicFile(file) {
  const type = String(file?.type || "").toLowerCase();
  const ext = fileExtension(file?.name);
  return type === "image/heic" || type === "image/heif" ||
    ext === "heic" || ext === "heif";
}

const SUPPORTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

// Perlu konversi? HEIC selalu; gambar pendukung yang kegedean;
// gambar jenis lain (bmp/gif/tiff dari galeri) juga dikonversi.
export function needsConversion(file) {
  if (!file) return false;
  if (isHeicFile(file)) return true;
  const type = String(file.type || "").toLowerCase();
  if (type.startsWith("image/") && !SUPPORTED_IMAGE_TYPES.includes(type)) return true;
  return SUPPORTED_IMAGE_TYPES.includes(type) && file.size > UPLOAD_MAX_BYTES;
}

export function convertedFileName(name) {
  const base = String(name || "foto").replace(/\.[a-z0-9]{1,8}$/i, "") || "foto";
  return `${base}.jpg`;
}

async function decodeImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch { /* jatuh ke <img> di bawah */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });
    return img;
  } finally {
    // Object URL dicabut sesudah gambar ter-decode ke canvas pemanggil;
    // di sini cukup jadwalkan pencabutan agar tidak bocor.
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

async function convertToJpeg(file) {
  const bitmap = await decodeImage(file);
  const width = bitmap.naturalWidth || bitmap.width;
  const height = bitmap.naturalHeight || bitmap.height;
  if (!width || !height) throw new Error("decode-failed");
  const scale = Math.min(1, UPLOAD_MAX_DIMENSION / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (typeof bitmap.close === "function") bitmap.close();
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.88),
  );
  if (!blob) throw new Error("encode-failed");
  return new File([blob], convertedFileName(file.name), { type: "image/jpeg" });
}

// Siapkan file untuk diunggah. Mengembalikan { file } siap kirim
// atau { error: "unsupported" | "too_big" | "convert_failed" } —
// pemanggil menampilkan pesan jujur sesuai sebabnya.
export async function prepareUploadFile(file, { allowPdf = false } = {}) {
  if (!file) return { error: "unsupported" };
  const type = String(file.type || "").toLowerCase();
  const ext = fileExtension(file.name);
  const isPdf = type === "application/pdf" || ext === "pdf";
  if (isPdf) {
    if (!allowPdf) return { error: "unsupported" };
    return file.size > UPLOAD_MAX_BYTES ? { error: "too_big" } : { file };
  }
  const isImage = type.startsWith("image/") || isHeicFile(file) ||
    ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext);
  if (!isImage) return { error: "unsupported" };
  if (!needsConversion(file)) {
    return file.size > UPLOAD_MAX_BYTES ? { error: "too_big" } : { file };
  }
  try {
    const converted = await convertToJpeg(file);
    if (converted.size > UPLOAD_MAX_BYTES) return { error: "too_big" };
    return { file: converted };
  } catch {
    return { error: "convert_failed" };
  }
}

// POST multipart dengan timeout (default 60 detik untuk unggahan di
// jaringan seluler). Mengembalikan { res, raw }; melempar hanya bila
// jaringan gagal/timeout — pemanggil membedakan lewat err.name.
export async function postMultipart(url, form, { timeoutMs = 60000 } = {}) {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  try {
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      body: form,
      signal: controller?.signal,
    });
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    return { res, raw };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
