// Kamus auth dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di auth-id.js + auth-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { authId } from "./auth-id.js";
import { authEn } from "./auth-en.js";

export const authDict = { id: authId, en: authEn };
