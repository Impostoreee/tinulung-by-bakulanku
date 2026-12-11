import "../../ui-tfood-pages.css";
import { TFoodHistory } from "../../components/TFoodPages";

export const metadata = { title: "Riwayat T-Food | Tinulung" };

// Riwayat T-Food (Paket C): order makanan asli dari
// GET /rides/history (endpoint Aktivitas), disaring T-Food.
// Isi + data di app/components/TFoodPages.jsx.
export default function TFoodHistoryPage() {
  return <TFoodHistory />;
}
