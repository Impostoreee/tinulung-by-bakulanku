// Kamus help dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di help-id.js + help-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { helpId } from "./help-id.js";
import { helpEn } from "./help-en.js";

export const helpDict = { id: helpId, en: helpEn };
