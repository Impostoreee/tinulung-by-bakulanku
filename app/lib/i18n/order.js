// Kamus order dua bahasa — pembungkus kompatibilitas (performa
// 12 Des 2026). Isi sebenarnya di order-id.js + order-en.js yang
// dipisah per bahasa; impor berkas ini hanya untuk pemakai yang
// memang butuh dua bahasa sekaligus (server / fallback area).
import { orderId } from "./order-id.js";
import { orderEn } from "./order-en.js";

export const orderDict = { id: orderId, en: orderEn };
