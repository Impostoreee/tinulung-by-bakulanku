// Kamus tdelivere-app dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di tdelivere-app-id.js + tdelivere-app-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { tdelivereAppId } from "./tdelivere-app-id.js";
import { tdelivereAppEn } from "./tdelivere-app-en.js";

export const tdelivereAppDict = { id: tdelivereAppId, en: tdelivereAppEn };
