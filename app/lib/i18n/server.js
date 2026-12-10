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
