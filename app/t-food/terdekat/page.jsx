import { TFoodNearest } from "../../components/TFoodHome";
import "../../ui-tfood.css";

export const metadata = { title: "Warung Terdekat — T-Food | Tinulung" };

// Warung Terdekat (Paket A, 11 Des 2026): daftar warung yang
// sedang buka yang sama seperti Beranda T-Food, diurutkan jarak
// estimasi garis lurus ke lokasi antar pelanggan.
export default function TFoodTerdekatPage() {
  return <TFoodNearest />;
}
