// Kecilkan foto sebelum diunggah driver (performa 12 Des 2026):
// foto kamera HP 3-5 MB di jaringan lambat membuat unggah dokumen/
// foto bukti lama dan sering gagal. Gambar diperkecil ke maks
// 1600px sisi terpanjang + JPEG kualitas 0,82 (teks KTP/SIM tetap
// terbaca) — biasanya jadi 200-500 KB. Berkas kecil, PDF, dan
// kegagalan apa pun mengembalikan berkas asli apa adanya; unggahan
// tidak pernah digagalkan oleh pengecilan ini.
export function shouldShrinkImage(file) {
  if (!file || typeof file.size !== "number") return false;
  if (!String(file.type || "").startsWith("image/")) return false;
  if (file.type === "image/gif" || file.type === "image/svg+xml") return false;
  return file.size > 350 * 1024;
}

export async function shrinkImageFile(file, { maxDim = 1600, quality = 0.82 } = {}) {
  if (!shouldShrinkImage(file)) return file;
  try {
    let bitmap = null;
    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(file).catch(() => null);
    }
    let width;
    let height;
    let source = bitmap;
    if (bitmap) {
      width = bitmap.width;
      height = bitmap.height;
    } else {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = url;
        });
        width = img.naturalWidth;
        height = img.naturalHeight;
        source = img;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (!width || !height) return file;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    if (bitmap && bitmap.close) bitmap.close();
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (!blob || blob.size >= file.size) return file;
    const name = String(file.name || "foto").replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() });
  } catch {
    return file;
  }
}
