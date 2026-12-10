// Inti i18n Tinulung — murni, boleh diimpor client maupun server
// (10 Des 2026). Menggabungkan kamus tiap area; area yang belum ada
// dibuat subagen paralel (auth, home, order, dashboard, help).
import { authDict } from "./auth";
import { homeDict } from "./home";
import { orderDict } from "./order";
import { dashboardDict } from "./dashboard";
import { helpDict } from "./help";
import { commonDict } from "./common";

// Kamus gabungan per bahasa: kunci area ditimpa sesuai urutan impor
// (common terakhir supaya kunci "common.*" selalu menang bila bentrok).
export const dictionaries = {
  id: {
    ...authDict.id,
    ...homeDict.id,
    ...orderDict.id,
    ...dashboardDict.id,
    ...helpDict.id,
    ...commonDict.id,
  },
  en: {
    ...authDict.en,
    ...homeDict.en,
    ...orderDict.en,
    ...dashboardDict.en,
    ...helpDict.en,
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
