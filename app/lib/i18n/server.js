// Bahasa sisi server — HANYA dipakai di Server Component
// (10 Des 2026). Baca cookie 'tinulung-lang'; fallback 'id'.
// Di Next.js 15/16, cookies() dari next/headers bersifat async,
// jadi fungsi ini async dan pemanggilnya wajib await.
import { cookies } from "next/headers";

export async function getServerLang() {
  const store = await cookies();
  const lang = store.get("tinulung-lang")?.value;
  return lang === "en" || lang === "id" ? lang : "id";
}

// Tema sisi server (11 Des 2026). Baca cookie 'tinulung-theme';
// fallback 'light'. Dipakai layout untuk atribut data-theme di <html>
// supaya render pertama sudah memakai tema yang dipilih pengguna.
export async function getServerTheme() {
  const store = await cookies();
  const theme = store.get("tinulung-theme")?.value;
  return theme === "dark" || theme === "light" ? theme : "light";
}
