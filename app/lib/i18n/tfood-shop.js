// Kamus tfood-shop dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di tfood-shop-id.js + tfood-shop-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { tfoodShopId } from "./tfood-shop-id.js";
import { tfoodShopEn } from "./tfood-shop-en.js";

export const tfoodShopDict = { id: tfoodShopId, en: tfoodShopEn };
