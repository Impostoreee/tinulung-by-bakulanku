// Kamus tbike dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di tbike-id.js + tbike-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { tbikeId } from "./tbike-id.js";
import { tbikeEn } from "./tbike-en.js";

export const tbikeDict = { id: tbikeId, en: tbikeEn };
