// Kamus home dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di home-id.js + home-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { homeId } from "./home-id.js";
import { homeEn } from "./home-en.js";

export const homeDict = { id: homeId, en: homeEn };
