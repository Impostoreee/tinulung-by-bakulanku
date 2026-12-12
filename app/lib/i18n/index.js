// Inti i18n Tinulung dua bahasa (server + pemakai yang memang
// butuh dua bahasa). PERFORMA (12 Des 2026): komponen client
// JANGAN mengimpor berkas ini — kamus English ikut terunduh.
// Client pelanggan memakai FullLanguageProvider (kamus id statis
// dari customer-id.js, kamus en dinamis dari customer-en.js);
// teks lewat useLanguage().t. Berkas ini tetap untuk layout
// server (label NAV) dan kompatibilitas.
import { customerIdDict } from "./customer-id.js";
import { customerEnDict } from "./customer-en.js";

export const dictionaries = {
  id: customerIdDict,
  en: customerEnDict,
};

// t(lang, key): terjemahan bahasa aktif; fallback ke 'id',
// lalu ke key itu sendiri bila tidak ada di kedua bahasa.
export function t(lang, key) {
  const dict = dictionaries[lang] || dictionaries.id;
  if (dict && dict[key] !== undefined) return dict[key];
  if (lang !== "id" && dictionaries.id[key] !== undefined) return dictionaries.id[key];
  return key;
}
