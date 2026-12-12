"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { themeColorFor } from "../lib/theme-color";

// Tema Tinulung: 'light' (default) dan 'dark' (malam) — 11 Des 2026.
// Pilihan disimpan di localStorage + cookie 'tinulung-theme'
// (path=/, max-age 31536000) supaya Server Component ikut tahu
// lewat getServerTheme() di app/lib/i18n/server.js dan <html>
// sudah membawa data-theme yang benar sejak render pertama.
// Pola yang sama seperti LanguageProvider (bahasa).
const THEME_KEY = "tinulung-theme";
const ThemeContext = createContext({ theme: "light", setTheme: () => {} });

function readStoredTheme() {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // localStorage tidak tersedia — lanjut ke cookie.
  }
  const match = document.cookie.match(new RegExp(`(?:^|; )${THEME_KEY}=([^;]*)`));
  const cookieTheme = match ? decodeURIComponent(match[1]) : null;
  if (cookieTheme === "light" || cookieTheme === "dark") return cookieTheme;
  return "light";
}

function applyTheme(theme) {
  try {
    document.documentElement.dataset.theme = theme;
    // Bar browser mengikuti tema yang sedang aktif (Andrea
    // 12 Des 2026 19:50 WIB) — berubah langsung saat tema
    // diganti, tanpa muat ulang.
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", themeColorFor(theme));
  } catch {
    // Bukan di browser — abaikan.
  }
}

export function ThemeProvider({ children, serverTheme = "light" }) {
  const [theme, setThemeState] = useState(serverTheme);

  // Saat mount: localStorage dulu, bila kosong baca cookie,
  // bila kosong pakai tema dari server (cookie saat render).
  useEffect(() => {
    const stored = readStoredTheme();
    if (stored !== theme) {
      setThemeState(stored);
      applyTheme(stored);
    } else {
      applyTheme(stored);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setTheme = useCallback((value) => {
    if (value !== "light" && value !== "dark") return;
    setThemeState(value);
    applyTheme(value);
    try {
      window.localStorage.setItem(THEME_KEY, value);
    } catch {
      // localStorage tidak tersedia — cookie tetap ditulis.
    }
    document.cookie = `${THEME_KEY}=${value}; path=/; max-age=31536000`;
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
