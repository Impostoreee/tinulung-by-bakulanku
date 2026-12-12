// CSS T-Delivere hanya untuk segmen /t-delivere (performa
// 12 Des 2026) — lihat catatan app/t-food/layout.jsx.
import "../ui-tdelivere.css";
import "../ui-tdelivere-detail.css";
import "../ui-tdelivere-summary.css";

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
