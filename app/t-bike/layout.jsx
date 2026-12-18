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
  // themeColor tidak dideklarasikan: meta bar atas putih
  // terang / hitam malam dikelola skrip inline root +
  // ThemeProvider (lihat app/layout.jsx).
};

export default function TBikeLayout({ children }) {
  // Peta layar pertama: preconnect MapLibre CDN + tile TomTom
  // sejajar unduhan JS (performa 12 Des 2026).
  return (
    <>
      <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
      <link rel="preconnect" href="https://api.tomtom.com" crossOrigin="anonymous" />
      {/* MapLibre diunduh sejajar halaman, bukan baru saat peta
          pertama dipasang (peta terasa lama, Andrea 18 Des 2026). */}
      <link rel="preload" as="script" href="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js" />
      <link rel="preload" as="style" href="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css" />
      {children}
    </>
  );
}
