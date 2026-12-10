import "./globals.css";
import "./features.css"; // Blok Promo & Bantuan (dulu di globals.css) — dipisah 10 Des 2026 karena globals.css melewati batas argumen CLI skrip deploy (~96 KB/file).
import AppShell from "./components/AppShell";
import { getServerLang } from "./lib/i18n/server";
import { t } from "./lib/i18n";

export const metadata = {
  title: "Tinulung — T-Bike, T-Car, T-Delivere & T-Food Karesidenan Madiun",
  description: "Tinulung by Bakulanku: T-Bike (motor), T-Car (mobil), T-Delivere (antar paket), dan T-Food (pemesanan makanan) untuk Karesidenan Madiun. Pesan lewat dashboard pelanggan.",
};

// Kerangka halaman hidup di AppShell (client): /masuk, /daftar,
// /dashboard/masuk, /dashboard/daftar tampil tanpa chrome
// aplikasi (tanpa header/sidebar/menu bawah); rute lain memakai
// kerangka penuh seperti biasa.
export default async function RootLayout({ children }) {
  // Bahasa dari cookie 'tinulung-lang' (fallback 'id') — dipakai
  // untuk atribut <html lang> dan label NAV (i18n, 10 Des 2026).
  const lang = await getServerLang();
  const NAV = [
    { href: "/beranda", label: t(lang, "common.nav.home"), icon: "⌂" },
    { href: "/pesan-cepat", label: t(lang, "common.nav.quickOrder"), icon: "◎" },
    { href: "/layanan", label: t(lang, "common.nav.services"), icon: "▦" },
    { href: "/kalkulator-tarif", label: t(lang, "common.nav.fareCalculator"), icon: "▤" },
    { href: "/wilayah-layanan", label: t(lang, "common.nav.serviceArea"), icon: "▤" },
    { href: "/cara-pesan", label: t(lang, "common.nav.howToOrder"), icon: "☰" },
    { href: "/tanya-jawab", label: t(lang, "common.nav.faq"), icon: "?" },
  ];
  return (
    <html lang={lang}>
      <body>
        <AppShell nav={NAV}>{children}</AppShell>
      </body>
    </html>
  );
}
