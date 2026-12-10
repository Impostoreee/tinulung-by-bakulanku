"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { t as translate } from "../lib/i18n";

// Bahasa Tinulung: 'id' (default) dan 'en' (10 Des 2026).
// Pilihan disimpan di localStorage + cookie 'tinulung-lang'
// (path=/, max-age 31536000) supaya Server Component ikut tahu
// lewat getServerLang() di app/lib/i18n/server.js.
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

export function LanguageProvider({ children }) {
  const router = useRouter();
  const [lang, setLangState] = useState("id");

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

  const t = useCallback((key) => translate(lang, key), [lang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
