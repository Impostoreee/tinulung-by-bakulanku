// Warna bar browser (meta theme-color) menyatu dengan header yang
// tampil (Andrea 12 Des 2026 19:50-19:54 WIB). Screenshot Andrea:
// Beranda header gradasi biru, bar atas navy gelap — akar: warna
// bar diambil dari tema (cookie malam #0a111c) padahal header di
// bawahnya biru di kedua tema, dan cookie bisa tidak sinkron
// dengan tema efektif localStorage sehingga Safari mengunci
// warna salah sejak muat pertama.
//
// Aturan: halaman berheader gradasi biru -> awal gradasi #274BA7
// di kedua tema. Halaman biasa -> warna latar atasnya: terang
// --bg #f4f7fd, malam --bg #0a111c (globals.css).
export const THEME_COLORS = {
  headerBlue: "#274BA7",
  light: "#f4f7fd",
  dark: "#0a111c",
};

// Rute yang header atasnya gradasi biru Tinulung di kedua tema.
export const BLUE_HEADER_PREFIXES = [
  "/beranda",
  "/t-bike",
  "/t-food",
  "/t-delivere",
  "/dashboard/profil",
  "/dashboard/keamanan",
  "/driver/dashboard",
  "/merchant",
];

export function hasBlueHeader(pathname) {
  if (!pathname) return false;
  return BLUE_HEADER_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function themeColorFor(theme, pathname) {
  if (hasBlueHeader(pathname)) return THEME_COLORS.headerBlue;
  return theme === "dark" ? THEME_COLORS.dark : THEME_COLORS.light;
}
