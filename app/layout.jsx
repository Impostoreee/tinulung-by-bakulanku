import "./globals.css";
import "./features.css"; // Blok Promo & Bantuan (dulu di globals.css) — dipisah 10 Des 2026 karena globals.css melewati batas argumen CLI skrip deploy (~96 KB/file).
import AppShell from "./components/AppShell";

export const metadata = {
  title: "Tinulung — T-Bike, T-Car, T-Delivere & T-Food Karesidenan Madiun",
  description: "Tinulung by Bakulanku: T-Bike (motor), T-Car (mobil), T-Delivere (antar paket), dan T-Food (pemesanan makanan) untuk Karesidenan Madiun. Pesan lewat dashboard pelanggan.",
};

const NAV = [
  { href: "/beranda", label: "Beranda", icon: "⌂" },
  { href: "/pesan-cepat", label: "Pesan Cepat", icon: "◎" },
  { href: "/layanan", label: "Layanan", icon: "▦" },
  { href: "/kalkulator-tarif", label: "Kalkulator Tarif", icon: "▤" },
  { href: "/wilayah-layanan", label: "Wilayah Layanan", icon: "▤" },
  { href: "/cara-pesan", label: "Cara Pesan", icon: "☰" },
  { href: "/tanya-jawab", label: "Tanya Jawab", icon: "?" },
];

// Kerangka halaman hidup di AppShell (client): /masuk, /daftar,
// /dashboard/masuk, /dashboard/daftar tampil tanpa chrome
// aplikasi (tanpa header/sidebar/menu bawah); rute lain memakai
// kerangka penuh seperti biasa.
export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body>
        <AppShell nav={NAV}>{children}</AppShell>
      </body>
    </html>
  );
}
