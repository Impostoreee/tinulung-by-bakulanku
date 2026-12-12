// Kamus tdelivere-home dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di tdelivere-home-id.js + tdelivere-home-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { tdelivereHomeId } from "./tdelivere-home-id.js";
import { tdelivereHomeEn } from "./tdelivere-home-en.js";

export const tdelivereHomeDict = { id: tdelivereHomeId, en: tdelivereHomeEn };
