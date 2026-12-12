// Pembuat thumbnail server untuk gambar privat (dokumen driver,
// foto bukti) — performa 12 Des 2026. sharp dimuat dinamis dan
// setiap kegagalan (sharp tidak tersedia, gambar rusak, format tak
// didukung) mengembalikan null supaya pemanggil menyajikan berkas
// asli seperti sebelumnya; thumbnail tidak pernah menggagalkan
// unduhan. Hasil WebP lebar maks `width`, tidak pernah diperbesar.
export async function makeThumbnail(buffer, mimeType, width) {
  const w = Math.round(Number(width));
  if (!buffer || !Number.isFinite(w) || w < 48 || w > 512) return null;
  const mime = String(mimeType || "").toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) return null;
  try {
    const sharp = (await import("sharp")).default;
    const data = await sharp(buffer, { failOn: "none" })
      .rotate()
      .resize({ width: w, withoutEnlargement: true })
      .webp({ quality: 72 })
      .toBuffer();
    if (!data || data.length >= buffer.length) return null;
    return { data, contentType: "image/webp" };
  } catch {
    return null;
  }
}

// Lebar thumbnail yang diminta query ?thumb= (null = berkas asli).
export function thumbWidthParam(request) {
  try {
    const raw = new URL(request.url).searchParams.get("thumb");
    if (!raw) return null;
    const w = Math.round(Number(raw));
    return Number.isFinite(w) && w >= 48 && w <= 512 ? w : null;
  } catch {
    return null;
  }
}
