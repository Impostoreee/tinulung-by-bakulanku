// Warna bar browser (meta theme-color) mengikuti tema aktif
// (Andrea 12 Des 2026 19:50 WIB): tema terang memakai biru
// header Tinulung, tema malam memakai warna latar malam website
// (--bg di globals.css) supaya status bar/toolbar Safari &
// Chrome menyatu dengan halaman, bukan biru terang.
export const THEME_COLORS = {
  light: "#274BA7",
  dark: "#0a111c",
};

export function themeColorFor(theme) {
  return theme === "dark" ? THEME_COLORS.dark : THEME_COLORS.light;
}
