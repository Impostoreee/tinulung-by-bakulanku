import "./globals.css";
import "./features.css"; // Blok Promo & Bantuan (dulu di globals.css) — dipisah 10 Des 2026 karena globals.css melewati batas argumen CLI skrip deploy (~96 KB/file).
import "./ui-reference.css"; // Pola komponen referensi UI untuk semua halaman customer (Andrea 11 Des 2026).
import "./ui-beranda.css";
import "./ui-aktivitas.css";
import "./ui-dompet.css";
import "./ui-promo.css"; // Pengetatan Promo ke pratinjau (11 Des 2026) — setelah ui-dompet agar menang cascade atas .pr-*/.prx-* lama.
import "./ui-profil.css";
import "./ui-wizard.css";
import "./ui-auth.css";
import "./ui-trip.css";
import "./ui-merchant.css"; // Pemilih outlet + peran staf portal merchant (Batch F).
import "./ui-tfood.css"; // T-Food customer layar penuh pola pratinjau (Andrea 11 Des 23:13 WIB).
import "./ui-tfood-shop.css";
import "./ui-tfood-pages.css";
import "./ui-fake-order.css"; // Anti fake-order: peringatan + laporan driver.
import "./ui-tdelivere.css"; // T-Delivere customer layar penuh pola pratinjau (Andrea 11 Des 23:57 WIB).
import "./ui-tdelivere-detail.css";
import "./ui-tdelivere-summary.css";
import "./ui-tbike.css"; // T-Bike/T-Car customer layar penuh pola pratinjau (Andrea 12 Des 12:45 WIB).
import { headers } from "next/headers";
import AppShell from "./components/AppShell";
import { getServerLang, getServerTheme } from "./lib/i18n/server";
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
  // Tema dari cookie 'tinulung-theme' (fallback 'light') — dipakai
  // untuk atribut data-theme di <html> (11 Des 2026).
  // Host driver (Andrea, 11 Des 2026): portal driver di subdomain
  // driver.tinulung.web.id tampil TANPA chrome aplikasi (tanpa
  // header, sidebar, menu bawah) — layar penuh berisi masuk &
  // daftar saja. Diteruskan ke AppShell sebagai prop, karena
  // usePathname() di client tidak bisa membedakan host.
  const theme = await getServerTheme();
  const host = ((await headers()).get("host") || "")
    .split(":")[0]
    .toLowerCase();
  const isDriverHost = host === "driver.tinulung.web.id";
  // Host merchant (Batch A T Merchant, 11 Des 2026): portal merchant
  // di subdomain merchant.tinulung.web.id juga tampil TANPA chrome
  // aplikasi, pola yang sama dengan host driver di atas.
  const isMerchantHost = host === "merchant.tinulung.web.id";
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
    <html lang={lang} data-theme={theme}>
      <head>
        {/* Plus Jakarta Sans — font dashboard Modernize; hanya dipakai
            area admin (.adm-layout), halaman lain tetap Outfit/system.
            File font baru diunduh bila font dipakai (halaman admin). */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content="#274BA7" />
        <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body>
        <AppShell nav={NAV} driverHost={isDriverHost} merchantHost={isMerchantHost} serverTheme={theme}>{children}</AppShell>
      </body>
    </html>
  );
}
