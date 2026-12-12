// Judul tab Dashboard driver (inspeksi 12 Des 2026). page.jsx
// adalah client component sehingga tidak bisa mengekspor metadata
// — layout server per rute ini yang menyediakannya, pola
// generateMetadata seperti app/kebijakan-privasi/page.jsx.
import { getServerLang } from "../../lib/i18n/server";
import { driverDict } from "../../lib/i18n/driver";

export async function generateMetadata() {
  const lang = await getServerLang();
  const d = driverDict[lang] || driverDict.id;
  return { title: `${d["drv.dash.title"]} | Tinulung` };
}

export default function DriverDashboardLayout({ children }) {
  return children;
}
