// Kamus pelanggan Bahasa Indonesia gabungan semua area (performa
// 12 Des 2026). Ini satu-satunya kamus yang diunduh pelanggan
// berbahasa Indonesia; kamus English (customer-en.js) dimuat
// dinamis hanya bila bahasa English dipilih. Urutan gabung sama
// persis index.js lama (common terakhir supaya "common.*" menang).
import { authId } from "./auth-id.js";
import { homeId } from "./home-id.js";
import { orderId } from "./order-id.js";
import { dashboardId } from "./dashboard-id.js";
import { helpId } from "./help-id.js";
import { tfoodId } from "./tfood-id.js";
import { tfoodShopId } from "./tfood-shop-id.js";
import { tfoodPagesId } from "./tfood-pages-id.js";
import { tdelivereHomeId } from "./tdelivere-home-id.js";
import { tdelivereDetailId } from "./tdelivere-detail-id.js";
import { tdelivereSummaryId } from "./tdelivere-summary-id.js";
import { tdelivereAppId } from "./tdelivere-app-id.js";
import { tbikeId } from "./tbike-id.js";
import { commonId } from "./common-id.js";

export const customerIdDict = {
  ...authId,
  ...homeId,
  ...orderId,
  ...dashboardId,
  ...helpId,
  ...tfoodId,
  ...tfoodShopId,
  ...tfoodPagesId,
  ...tdelivereHomeId,
  ...tdelivereDetailId,
  ...tdelivereSummaryId,
  ...tdelivereAppId,
  ...tbikeId,
  ...commonId,
};
