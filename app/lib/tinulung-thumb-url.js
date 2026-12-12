// URL thumbnail untuk berkas gambar privat (dokumen driver, foto
// bukti order): route /file menerima ?thumb=<lebar> dan menyajikan
// versi kecil (performa 12 Des 2026 — thumbnail 72px sebelumnya
// mengunduh foto penuh s.d. 5 MB). URL tanpa /file (tautan eksternal
// era lama) dibiarkan apa adanya.
export function thumbUrl(url, width) {
  if (!url || typeof url !== "string") return url;
  if (!url.includes("/file")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}thumb=${width}`;
}
