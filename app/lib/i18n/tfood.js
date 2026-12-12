// Kamus tfood dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di tfood-id.js + tfood-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { tfoodId } from "./tfood-id.js";
import { tfoodEn } from "./tfood-en.js";

export const tfoodDict = { id: tfoodId, en: tfoodEn };
