// Judul tab Dashboard driver (inspeksi 12 Des 2026). page.jsx
// adalah client component sehingga tidak bisa mengekspor metadata
// — layout server per rute ini yang menyediakannya, pola
// generateMetadata seperti app/kebijakan-privasi/page.jsx.
import { getServerLang } from "../../lib/i18n/server";
import { driverDict } from "../../lib/i18n/driver";
// CSS chat order (ui-aktivitas), SOS (ui-trip), anti fake-order
// (ui-fake-order) hanya untuk dashboard driver (performa
// 12 Des 2026); urutan lama root dipertahankan.
import "../../ui-aktivitas.css";
import "../../ui-trip.css";
import "../../ui-fake-order.css";

export async function generateMetadata() {
  const lang = await getServerLang();
  const d = driverDict[lang] || driverDict.id;
  return { title: `${d["drv.dash.title"]} | Tinulung` };
}

export default function DriverDashboardLayout({ children }) {
  // Performa (12 Des 2026): peta Beranda adalah layar pertama —
  // MapLibre dari CDN + tile TomTom disiapkan sejajar unduhan JS
  // aplikasi (preconnect + preload), bukan baru dimulai sesudah
  // hidrasi. Hanya bila key TomTom terkonfigurasi.
  const configured = Boolean((process.env.NEXT_PUBLIC_TOMTOM_API_KEY || "").trim());
  return (
    <>
      {configured && (
        <>
          <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
          <link rel="preconnect" href="https://api.tomtom.com" crossOrigin="anonymous" />
          <link
            rel="preload"
            href="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js"
            as="script"
          />
          <link
            rel="preload"
            href="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css"
            as="style"
          />
        </>
      )}
      {children}
    </>
  );
}
