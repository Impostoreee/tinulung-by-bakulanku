import "./globals.css";
import "./features.css"; // Blok Promo & Bantuan (dulu di globals.css) — dipisah 10 Des 2026 karena globals.css melewati batas argumen CLI skrip deploy (~96 KB/file).
import "./ui-reference.css"; // Pola komponen referensi UI untuk semua halaman customer (Andrea 11 Des 2026).
// CSS per segmen (performa 12 Des 2026): ui-beranda, ui-aktivitas,
// ui-profil, ui-wizard, ui-auth, ui-trip, ui-fake-order, ui-merchant,
// ui-tfood*, ui-tdelivere*, ui-tbike, ui-dompet, ui-promo diimpor
// layout segmen rute yang memakainya saja (urutan cascade lama
// dipertahankan di tiap segmen) — rute lain tidak mengunduhnya.
import { headers } from "next/headers";
import AppShell from "./components/AppShell";
import { getServerLang, getServerTheme } from "./lib/i18n/server";
import { themeColorFor } from "./lib/theme-color";
import { t } from "./lib/i18n";

export const metadata = {
  title: "Tinulung — T-Bike, T-Car, T-Delivere & T-Food Karesidenan Madiun",
  description: "Tinulung by Bakulanku: T-Bike (motor), T-Car (mobil), T-Delivere (antar paket), dan T-Food (pemesanan makanan) untuk Karesidenan Madiun. Pesan lewat dashboard pelanggan.",
};

// viewport-fit=cover seluruh website (Andrea 12 Des 2026
// 18:25 WIB): tanpa ini Safari iOS tidak memperluas halaman ke
// bawah status bar, sehingga header biru Beranda berhenti di
// bawah jam dan ada pita putih di atasnya. Dengan cover, warna
// header memenuhi sampai bar atas; konten dijaga tidak tertutup
// jam lewat padding env(safe-area-inset-top) di chrome/header
// (globals.css, ui-beranda.css, ui-profil.css, dan header
// T-Food/T-Delivere/T-Bike yang sudah memakainya).
// themeColor mengikuti tema tersimpan (cookie) sejak render
// pertama (Andrea 12 Des 2026 19:50 WIB): terang biru header
// #274BA7, malam latar malam #0a111c — tanpa kilasan warna
// salah. Ganti tema di Pengaturan memperbarui meta langsung
// lewat ThemeProvider.
export async function generateViewport() {
  const theme = await getServerTheme();
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor: themeColorFor(theme),
  };
}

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
        {/* Plus Jakarta Sans kini self-hosted (@font-face di
            app/features.css, berkas variabel latin 27 KB) — tidak ada
            lagi stylesheet Google Fonts render-blocking di semua
            halaman (performa 12 Des 2026). Font hanya diunduh
            halaman yang memakainya (driver/admin). */}
        <link rel="manifest" href="/manifest.webmanifest" />
      </head>
      <body>
        <AppShell nav={NAV} driverHost={isDriverHost} merchantHost={isMerchantHost} serverTheme={theme}>{children}</AppShell>
      </body>
    </html>
  );
}
