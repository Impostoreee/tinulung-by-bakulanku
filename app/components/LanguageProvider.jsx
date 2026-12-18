"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { driverSharedDict } from "../lib/i18n/driver-shared";

// Bahasa Tinulung: 'id' (default) dan 'en' (10 Des 2026).
// Pilihan disimpan di localStorage + cookie 'tinulung-lang'
// (path=/, max-age 31536000) supaya Server Component ikut tahu
// lewat getServerLang() di app/lib/i18n/server.js.
//
// PERFORMA (12 Des 2026): provider ini RINGAN — t() hanya mengenal
// kamus kecil komponen bersama driver (peta/chat/SOS/harga barang,
// app/lib/i18n/driver-shared.js). Kamus pelanggan lengkap
// (±300 KB sumber dua bahasa) hanya dimuat FullLanguageProvider
// yang di-dynamic-import AppShell untuk rute pelanggan; portal
// driver/merchant/admin tidak lagi mengunduhnya. Portal memakai
// kamus areanya sendiri (driverDict/merchantDict/adminDict) lewat
// lang dari konteks ini.
const LANG_KEY = "tinulung-lang";
const LanguageContext = createContext({ lang: "id", setLang: () => {}, t: (key) => key });

function readStoredLang() {
  try {
    const stored = window.localStorage.getItem(LANG_KEY);
    if (stored === "id" || stored === "en") return stored;
  } catch {
    // localStorage tidak tersedia — lanjut ke cookie.
  }
  const match = document.cookie.match(new RegExp(`(?:^|; )${LANG_KEY}=([^;]*)`));
  const cookieLang = match ? decodeURIComponent(match[1]) : null;
  if (cookieLang === "id" || cookieLang === "en") return cookieLang;
  return "id";
}

// translate(lang, key) opsional: penerjemah kamus lengkap.
// idDict + loadEn (performa 12 Des 2026): FullLanguageProvider
// menyuntikkan kamus Indonesia statis dan pemuat dinamis kamus
// English — kamus English hanya diunduh bila bahasa English
// aktif/dipilih, selama belum termuat t() memakai teks Indonesia
// (sama seperti kilas awal sebelumnya saat server me-render 'id').
// Tanpa keduanya t() memakai kamus kecil di atas (fallback 'id',
// lalu key itu sendiri — sama seperti lib/i18n).
export function LanguageProvider({ translate = null, idDict = null, loadEn = null, children }) {
  const router = useRouter();
  const [lang, setLangState] = useState("id");
  const [enDict, setEnDict] = useState(null);

  // Muat kamus English sekali saja saat bahasa English aktif
  // (pilihan tersimpan atau baru dipilih di sheet bahasa).
  useEffect(() => {
    if (lang !== "en" || enDict || !loadEn) return undefined;
    let cancelled = false;
    loadEn()
      .then((dict) => { if (!cancelled && dict) setEnDict(dict); })
      .catch(() => { /* gagal muat: teks Indonesia tetap tampil */ });
    return () => { cancelled = true; };
  }, [lang, enDict, loadEn]);

  // Saat mount: localStorage dulu, bila kosong baca cookie,
  // bila kosong tetap 'id'. (Server selalu me-render 'id';
  // sinkronisasi di sini hanya terjadi di client.)
  useEffect(() => {
    const stored = readStoredLang();
    if (stored !== "id") setLangState(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setLang = useCallback(
    (code) => {
      if (code !== "id" && code !== "en") return;
      setLangState(code);
      try {
        window.localStorage.setItem(LANG_KEY, code);
      } catch {
        // localStorage tidak tersedia — cookie tetap ditulis.
      }
      document.cookie = `${LANG_KEY}=${code}; path=/; max-age=31536000`;
      // Server Component ikut me-render ulang dengan bahasa baru.
      router.refresh();
    },
    [router]
  );

  const t = useCallback(
    (key, params) => {
      let text;
      if (translate) text = translate(lang, key);
      else if (idDict) {
        if (lang === "en" && enDict && enDict[key] !== undefined) text = enDict[key];
        else if (idDict[key] !== undefined) text = idDict[key];
        else text = key;
      } else {
        const dict = driverSharedDict[lang] || driverSharedDict.id;
        if (dict && dict[key] !== undefined) text = dict[key];
        else if (driverSharedDict.id[key] !== undefined) text = driverSharedDict.id[key];
        else text = key;
      }
      // Isi placeholder {min}/{name}/dst. (bug 18 Des 2026: sheet
      // mencari driver menampilkan "{min} mnt" mentah karena t()
      // mengabaikan argumen kedua).
      if (params && typeof text === "string") {
        text = text.replace(/\{(\w+)\}/g, (m, name) =>
          params[name] !== undefined ? String(params[name]) : m,
        );
      }
      return text;
    },
    [lang, translate, idDict, enDict]
  );

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
