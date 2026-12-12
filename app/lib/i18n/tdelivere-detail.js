// Kamus tdelivere-detail dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di tdelivere-detail-id.js + tdelivere-detail-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { tdelivereDetailId } from "./tdelivere-detail-id.js";
import { tdelivereDetailEn } from "./tdelivere-detail-en.js";

export const tdelivereDetailDict = { id: tdelivereDetailId, en: tdelivereDetailEn };
