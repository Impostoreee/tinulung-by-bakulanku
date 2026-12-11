import "../../ui-tfood-pages.css";
import { TFoodPromo } from "../../components/TFoodPages";

export const metadata = { title: "Promo T-Food | Tinulung" };

// Promo T-Food (Paket C): voucher asli PROMOS + promo warung asli
// GET /food/merchants. Isi + data di app/components/TFoodPages.jsx.
export default function TFoodPromoPage() {
  return <TFoodPromo />;
}
