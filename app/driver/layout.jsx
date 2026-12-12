// Kerangka portal driver (performa 12 Des 2026): preload font
// Plus Jakarta Sans self-hosted supaya teks driver tidak berkedip
// berganti font (FOUT) — font dipakai semua halaman portal.
export default function DriverLayout({ children }) {
  return (
    <>
      <link
        rel="preload"
        href="/fonts/plus-jakarta-sans-latin.woff2"
        as="font"
        type="font/woff2"
        crossOrigin="anonymous"
      />
      {children}
    </>
  );
}
