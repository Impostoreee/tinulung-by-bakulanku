// Inti i18n Tinulung — murni, boleh diimpor client maupun server
// (10 Des 2026). Menggabungkan kamus tiap area; area yang belum ada
// dibuat subagen paralel (auth, home, order, dashboard, help).
import { authDict } from "./auth";
import { homeDict } from "./home";
import { orderDict } from "./order";
import { dashboardDict } from "./dashboard";
import { helpDict } from "./help";
import { commonDict } from "./common";
import { tfoodDict } from "./tfood";
import { tfoodShopDict } from "./tfood-shop";
import { tfoodPagesDict } from "./tfood-pages";
import { tdelivereHomeDict } from "./tdelivere-home";
import { tdelivereDetailDict } from "./tdelivere-detail";
import { tdelivereSummaryDict } from "./tdelivere-summary";
import { tdelivereAppDict } from "./tdelivere-app";
import { tbikeDict } from "./tbike";

// Kamus gabungan per bahasa: kunci area ditimpa sesuai urutan impor
// (common terakhir supaya kunci "common.*" selalu menang bila bentrok).
export const dictionaries = {
  id: {
    ...authDict.id,
    ...homeDict.id,
    ...orderDict.id,
    ...dashboardDict.id,
    ...helpDict.id,
    ...tfoodDict.id,
    ...tfoodShopDict.id,
    ...tfoodPagesDict.id,
    ...tdelivereHomeDict.id,
    ...tdelivereDetailDict.id,
    ...tdelivereSummaryDict.id,
    ...tdelivereAppDict.id,
    ...tbikeDict.id,
    ...commonDict.id,
  },
  en: {
    ...authDict.en,
    ...homeDict.en,
    ...orderDict.en,
    ...dashboardDict.en,
    ...helpDict.en,
    ...tfoodDict.en,
    ...tfoodShopDict.en,
    ...tfoodPagesDict.en,
    ...tdelivereHomeDict.en,
    ...tdelivereDetailDict.en,
    ...tdelivereSummaryDict.en,
    ...tdelivereAppDict.en,
    ...tbikeDict.en,
    ...commonDict.en,
  },
};

// t(lang, key): terjemahan bahasa aktif; fallback ke 'id',
// lalu ke key itu sendiri bila tidak ada di kedua bahasa.
export function t(lang, key) {
  const dict = dictionaries[lang] || dictionaries.id;
  if (dict && dict[key] !== undefined) return dict[key];
  if (lang !== "id" && dictionaries.id[key] !== undefined) return dictionaries.id[key];
  return key;
}
