// Kamus tfood-pages dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di tfood-pages-id.js + tfood-pages-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { tfoodPagesId } from "./tfood-pages-id.js";
import { tfoodPagesEn } from "./tfood-pages-en.js";

export const tfoodPagesDict = { id: tfoodPagesId, en: tfoodPagesEn };
