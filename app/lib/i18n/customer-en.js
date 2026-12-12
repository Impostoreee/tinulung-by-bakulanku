// Kamus pelanggan English gabungan semua area (performa
// 12 Des 2026). HANYA dimuat dinamis (dynamic import di
// FullLanguageProvider) bila pelanggan memilih English —
// pelanggan Bahasa Indonesia tidak mengunduh berkas ini.
// Urutan gabung sama persis index.js lama (common terakhir).
import { authEn } from "./auth-en.js";
import { homeEn } from "./home-en.js";
import { orderEn } from "./order-en.js";
import { dashboardEn } from "./dashboard-en.js";
import { helpEn } from "./help-en.js";
import { tfoodEn } from "./tfood-en.js";
import { tfoodShopEn } from "./tfood-shop-en.js";
import { tfoodPagesEn } from "./tfood-pages-en.js";
import { tdelivereHomeEn } from "./tdelivere-home-en.js";
import { tdelivereDetailEn } from "./tdelivere-detail-en.js";
import { tdelivereSummaryEn } from "./tdelivere-summary-en.js";
import { tdelivereAppEn } from "./tdelivere-app-en.js";
import { tbikeEn } from "./tbike-en.js";
import { commonEn } from "./common-en.js";

export const customerEnDict = {
  ...authEn,
  ...homeEn,
  ...orderEn,
  ...dashboardEn,
  ...helpEn,
  ...tfoodEn,
  ...tfoodShopEn,
  ...tfoodPagesEn,
  ...tdelivereHomeEn,
  ...tdelivereDetailEn,
  ...tdelivereSummaryEn,
  ...tdelivereAppEn,
  ...tbikeEn,
  ...commonEn,
};
