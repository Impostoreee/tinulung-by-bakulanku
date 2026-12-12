// Kerangka portal admin (performa 12 Des 2026): preload font
// Plus Jakarta Sans self-hosted hanya di admin (pola portal
// driver) — halaman pelanggan tidak mengunduh font ini, admin
// tetap Plus Jakarta Sans tanpa kedip berganti font.
export default function AdminLayout({ children }) {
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
