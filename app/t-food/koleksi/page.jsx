import "../../ui-tfood-pages.css";
import { TFoodCollection } from "../../components/TFoodPages";

export const metadata = { title: "Koleksi | Tinulung" };

// Koleksi T-Food (Paket C): belum ada tabel/API favorit merchant,
// jadi keadaan kosong jujur. Isi di app/components/TFoodPages.jsx.
export default function TFoodCollectionPage() {
  return <TFoodCollection />;
}
