// Kamus dashboard dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di dashboard-id.js + dashboard-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { dashboardId } from "./dashboard-id.js";
import { dashboardEn } from "./dashboard-en.js";

export const dashboardDict = { id: dashboardId, en: dashboardEn };
