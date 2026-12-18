import TFoodHome from "../components/TFoodHome";
// CSS Paket A diimpor di halaman supaya layar tetap bergaya walau
// koordinator belum menambahkannya ke layout.jsx (impor ganda file
// yang sama dideduplikasi bundler).
import "../ui-tfood.css";

export const metadata = { title: "T-Food | Tinulung" };

// Beranda T-Food (Paket A, 11 Des 2026; monokrom 18 Des): header polos +
// pill alamat antar (sheet Pilih lokasi), Koleksiku + Riwayat,
// banner voucher asli carousel, pencarian warung/menu asli, 4
// ubin, Pilihan untukmu, kategori kuliner, daftar warung yang
// sedang buka (GET /food/merchants). Tanpa menu bawah — chrome
// /t-food disembunyikan AppShell.
export default function TFoodPage() {
  return <TFoodHome />;
}
