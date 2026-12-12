// Kamus common dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di common-id.js + common-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { commonId } from "./common-id.js";
import { commonEn } from "./common-en.js";

export const commonDict = { id: commonId, en: commonEn };
