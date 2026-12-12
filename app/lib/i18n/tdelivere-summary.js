// Kamus tdelivere-summary dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di tdelivere-summary-id.js + tdelivere-summary-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { tdelivereSummaryId } from "./tdelivere-summary-id.js";
import { tdelivereSummaryEn } from "./tdelivere-summary-en.js";

export const tdelivereSummaryDict = { id: tdelivereSummaryId, en: tdelivereSummaryEn };
