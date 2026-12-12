// CSS T-Delivere hanya untuk segmen /t-delivere (performa
// 12 Des 2026) — lihat catatan app/t-food/layout.jsx.
import "../ui-tdelivere.css";
import "../ui-tdelivere-detail.css";
import "../ui-tdelivere-summary.css";
import "../ui-searching.css"; // layar mencari driver sesudah order

export default function TDelivereLayout({ children }) {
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

// Header gradasi biru di kedua tema: bar browser #274BA7 sejak
// render pertama, menyatu dengan header (Andrea 19:54 WIB).
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#274BA7",
};
