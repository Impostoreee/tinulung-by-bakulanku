// CSS T-Bike/T-Car hanya untuk segmen /t-bike (performa
// 12 Des 2026) — lihat catatan app/t-food/layout.jsx.
import "../ui-tbike.css";
import "../ui-searching.css"; // layar mencari driver sesudah order

// viewport-fit=cover terlingkup /t-bike (Andrea 12 Des 2026
// 18:16 WIB): tanpa ini Safari iOS tidak memperluas halaman ke
// bawah status bar, sehingga ada pita pucat kosong di atas peta
// layar rute/Set lokasi jemput. Dengan cover, peta memenuhi
// sampai bar atas; elemen melayang sudah memakai
// env(safe-area-inset-top) di ui-tbike.css. Segmen lain
// (Beranda, T-Food, T-Delivere, wizard) tidak berubah.
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Rebuild monokrom: bar atas putih terang / hitam malam.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function TBikeLayout({ children }) {
  // Peta layar pertama: preconnect MapLibre CDN + tile TomTom
  // sejajar unduhan JS (performa 12 Des 2026).
  return (
    <>
      <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
      <link rel="preconnect" href="https://api.tomtom.com" crossOrigin="anonymous" />
      {children}
    </>
  );
}
