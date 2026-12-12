// Uji logika murni magic bytes foto/dokumen (bug sisa A T-Merchant):
// validator tidak lagi percaya ekstensi + MIME klaim saja; isi file
// harus cocok. Jalankan: node scripts/test-merchant-photo-magic.mjs
import assert from "node:assert/strict";
import {
  detectFileMimeType,
  validateDocumentFile,
  validateMerchantPhotoFile,
  validateOrderPhotoFile,
  MAX_DOCUMENT_FILE_BYTES,
} from "../app/lib/tinulung-doc-storage.js";

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`OK   ${name}`);
}

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const png = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);
const webp = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
]);
const pdf = Buffer.from("%PDF-1.7\n", "ascii");
const html = Buffer.from("<html><script>alert(1)</script>", "ascii");
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">', "ascii");

ok("deteksi JPEG/PNG/WebP/PDF dari magic bytes", () => {
  assert.equal(detectFileMimeType(jpeg), "image/jpeg");
  assert.equal(detectFileMimeType(png), "image/png");
  assert.equal(detectFileMimeType(webp), "image/webp");
  assert.equal(detectFileMimeType(pdf), "application/pdf");
});

ok("isi bukan gambar/PDF tidak terdeteksi", () => {
  assert.equal(detectFileMimeType(html), null);
  assert.equal(detectFileMimeType(svg), null);
  assert.equal(detectFileMimeType(Buffer.from([0xff, 0xd8])), null);
  assert.equal(detectFileMimeType(Buffer.alloc(0)), null);
  assert.equal(detectFileMimeType(null), null);
  // RIFF tapi bukan WEBP (mis. WAV) ditolak.
  const wav = Buffer.concat([
    Buffer.from("RIFF", "ascii"),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from("WAVE", "ascii"),
  ]);
  assert.equal(detectFileMimeType(wav), null);
});

ok("foto merchant valid: detectedMime = isi file", () => {
  const check = validateMerchantPhotoFile({
    fileName: "warung.jpg",
    mimeType: "image/jpeg",
    sizeBytes: jpeg.length,
    buffer: jpeg,
  });
  assert.equal(check.ok, true);
  assert.equal(check.detectedMime, "image/jpeg");
});

ok("HTML diganti nama .jpg ditolak walau MIME klaim gambar", () => {
  const check = validateMerchantPhotoFile({
    fileName: "warung.jpg",
    mimeType: "image/jpeg",
    sizeBytes: html.length,
    buffer: html,
  });
  assert.equal(check.ok, false);
  assert.equal(check.detectedMime, null);
  assert.equal(check.code, "PHOTO_INVALID");
});

ok("isi PNG dengan klaim JPEG ditolak (klaim != isi)", () => {
  const check = validateMerchantPhotoFile({
    fileName: "warung.jpg",
    mimeType: "image/jpeg",
    sizeBytes: png.length,
    buffer: png,
  });
  assert.equal(check.ok, false);
  assert.equal(check.detectedMime, "image/png");
});

ok("ekstensi tidak cocok isi ditolak walau MIME klaim cocok isi", () => {
  const check = validateMerchantPhotoFile({
    fileName: "warung.png",
    mimeType: "image/jpeg",
    sizeBytes: jpeg.length,
    buffer: jpeg,
  });
  assert.equal(check.ok, false);
  assert.equal(check.detectedMime, "image/jpeg");
});

ok("PDF bukan foto merchant, tapi dokumen valid", () => {
  const photo = validateMerchantPhotoFile({
    fileName: "ktp.pdf",
    mimeType: "application/pdf",
    sizeBytes: pdf.length,
    buffer: pdf,
  });
  assert.equal(photo.ok, false);
  const doc = validateDocumentFile({
    fileName: "ktp.pdf",
    mimeType: "application/pdf",
    sizeBytes: pdf.length,
    buffer: pdf,
  });
  assert.equal(doc.ok, true);
  assert.equal(doc.detectedMime, "application/pdf");
});

ok("dokumen: isi WebP klaim WebP lolos, SVG klaim PNG ditolak", () => {
  assert.equal(
    validateDocumentFile({
      fileName: "foto.webp",
      mimeType: "image/webp",
      sizeBytes: webp.length,
      buffer: webp,
    }).ok,
    true,
  );
  assert.equal(
    validateDocumentFile({
      fileName: "foto.png",
      mimeType: "image/png",
      sizeBytes: svg.length,
      buffer: svg,
    }).ok,
    false,
  );
});

ok("tanpa buffer perilaku lama dipertahankan, detectedMime null", () => {
  const check = validateOrderPhotoFile({
    fileName: "bukti.png",
    mimeType: "image/png",
    sizeBytes: 1234,
  });
  assert.equal(check.ok, true);
  assert.equal(check.detectedMime, null);
});

ok("batas 5 MB tetap ditegakkan sebelum deteksi isi", () => {
  const check = validateMerchantPhotoFile({
    fileName: "besar.jpg",
    mimeType: "image/jpeg",
    sizeBytes: MAX_DOCUMENT_FILE_BYTES + 1,
    buffer: jpeg,
  });
  assert.equal(check.ok, false);
  assert.equal(check.code, "PHOTO_TOO_BIG");
});

console.log(`\n${passed} uji magic bytes lolos.`);
