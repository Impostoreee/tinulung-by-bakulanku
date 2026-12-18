// Warna bar browser (meta theme-color) menyatu dengan header yang
// tampil (Andrea 12 Des 2026 19:50-19:54 WIB).
//
// Rebuild monokrom customer (Andrea 18 Des 2026 14:08 WIB): semua
// rute customer berheader putih (terang) / hitam (malam), jadi bar
// browser customer #ffffff / #0a0a0a. Portal driver/merchant TIDAK
// ikut rebuild: header gradasi biru mereka tetap #274BA7 di kedua
// tema, halaman portal biasa tetap latar tema lama.
export const THEME_COLORS = {
  headerBlue: "#274BA7",
  light: "#f4f7fd",
  dark: "#0a111c",
  customerLight: "#ffffff",
  customerDark: "#0a0a0a",
};

// Rute portal yang header atasnya gradasi biru di kedua tema.
export const BLUE_HEADER_PREFIXES = [
  "/driver/dashboard",
  "/merchant",
];

const PORTAL_PREFIXES = ["/driver", "/merchant", "/admin"];

export function hasBlueHeader(pathname) {
  if (!pathname) return false;
  return BLUE_HEADER_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isPortalPath(pathname) {
  if (!pathname) return false;
  return PORTAL_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function themeColorFor(theme, pathname) {
  if (hasBlueHeader(pathname)) return THEME_COLORS.headerBlue;
  if (pathname && !isPortalPath(pathname)) {
    return theme === "dark"
      ? THEME_COLORS.customerDark
      : THEME_COLORS.customerLight;
  }
  return theme === "dark" ? THEME_COLORS.dark : THEME_COLORS.light;
}
