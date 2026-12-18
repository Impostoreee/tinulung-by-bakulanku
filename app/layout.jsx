import "./globals.css";
import "./features.css"; // Blok Promo & Bantuan (dulu di globals.css) — dipisah 10 Des 2026 karena globals.css melewati batas argumen CLI skrip deploy (~96 KB/file).
import "./ui-reference.css"; // Pola komponen referensi UI untuk semua halaman customer (Andrea 11 Des 2026).
import "./rebuild.css"; // Rebuild monokrom customer (Andrea 18 Des 2026): token + override ter-scope .rb-customer, portal tidak tersentuh.
// CSS per segmen (performa 12 Des 2026): ui-beranda, ui-aktivitas,
// ui-profil, ui-wizard, ui-auth, ui-trip, ui-fake-order, ui-merchant,
// ui-tfood*, ui-tdelivere*, ui-tbike, ui-dompet, ui-promo diimpor
// layout segmen rute yang memakainya saja (urutan cascade lama
// dipertahankan di tiap segmen) — rute lain tidak mengunduhnya.
import { headers } from "next/headers";
import AppShell from "./components/AppShell";
import { getServerLang, getServerTheme } from "./lib/i18n/server";
import { BLUE_HEADER_PREFIXES, THEME_COLORS } from "./lib/theme-color";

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
// themeColor menyatu dengan header yang tampil (Andrea
// 12 Des 2026 19:50-19:54 WIB): segmen berheader gradasi biru
// menimpa viewport-nya sendiri dengan #274BA7 di kedua tema;
// halaman biasa mengikuti latar tema. Skrip inline di <head>
// menyinkronkan tema efektif (localStorage) ke data-theme,
// cookie, dan meta SEBELUM paint pertama — Safari mengunci
// warna bar dari muat pertama, jadi meta yang baru dibetulkan
// sesudah mount tidak cukup (bar navy di atas header biru).
// Viewport WAJIB statis, bukan generateViewport async yang membaca
// cookie tema: meta viewport/theme-color hasil fungsi async masuk
// boundary metadata tertunda, dan di Next 16.5 + React 19 itu
// membuat SETIAP soft-navigation pelanggan crash di
// disappearLayoutEffects ("Cannot read properties of null (reading
// 'removeChild')") — URL berubah tapi tampilan tetap halaman lama
// (bug live 18 Des 2026: klik "Saya baru, daftar" dari sambutan
// /masuk tidak pernah menampilkan formulir /daftar). Nilai
// themeColor juga TIDAK dideklarasikan di viewport: meta
// theme-color kelolaan React yang isinya diubah skrip inline /
// ThemeProvider (mis. #ffffff -> #0a0a0a di tema malam) membuat
// soft-navigation crash yang sama. Meta itu dibuat + dijaga
// skrip inline di <head> dan ThemeProvider saja, disinkronkan
// ke tema + rute efektif sebelum paint pertama.
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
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
  // Manifest PWA per portal (Andrea 18 Des 2026): sebelumnya satu
  // manifest biru start_url /driver/dashboard dipakai SEMUA layar,
  // jadi customer yang memasang ke layar utama bisa splash biru
  // dan membuka dashboard driver. Customer kini monokrom mulai
  // /beranda; driver tetap persis manifest lama (biru, ikon biru,
  // /driver/dashboard); merchant/admin manifest biru sendiri.
  // Pathname diteruskan middleware (x-tinulung-pathname) supaya
  // /admin + /driver/* + /merchant/* di host preview/utama tidak
  // ikut manifest customer. themeColor TIDAK dideklarasikan di
  // viewport (crash soft-navigation, lihat catatan di atas).
  const pathname = (await headers()).get("x-tinulung-pathname") || "";
  const isAdminPath =
    pathname === "/admin" || pathname.startsWith("/admin/");
  const isDriverPath =
    isDriverHost ||
    pathname === "/driver" ||
    pathname.startsWith("/driver/");
  const isMerchantPath =
    isMerchantHost ||
    pathname === "/merchant" ||
    pathname.startsWith("/merchant/");
  const manifestHref = isDriverPath
    ? "/manifest-driver.webmanifest"
    : isMerchantPath
      ? "/manifest-merchant.webmanifest"
      : isAdminPath
        ? "/manifest-admin.webmanifest"
        : "/manifest.webmanifest";
  const appleTouchIcon =
    isDriverPath || isMerchantPath || isAdminPath
      ? "/tinulung-icon-192.png"
      : "/apple-touch-icon-mono.png";
  return (
    <html lang={lang} data-theme={theme}>
      <head>
        {/* Plus Jakarta Sans kini self-hosted (@font-face di
            app/features.css, berkas variabel latin 27 KB) — tidak ada
            lagi stylesheet Google Fonts render-blocking di semua
            halaman (performa 12 Des 2026). Font hanya diunduh
            halaman yang memakainya (driver/admin). */}
        <link rel="manifest" href={manifestHref} />
        <link rel="apple-touch-icon" href={appleTouchIcon} />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("tinulung-theme");if(t!=="light"&&t!=="dark"){var m=document.cookie.match(/(?:^|; )tinulung-theme=([^;]*)/);t=m?decodeURIComponent(m[1]):"light";if(t!=="light"&&t!=="dark")t="light";}document.documentElement.dataset.theme=t;document.cookie="tinulung-theme="+t+"; path=/; max-age=31536000";var blue=${JSON.stringify(BLUE_HEADER_PREFIXES)};var path=location.pathname;var isBlue=blue.some(function(p){return path===p||path.indexOf(p+"/")===0;});var isPortal=["/driver","/merchant","/admin"].some(function(p){return path===p||path.indexOf(p+"/")===0;});var color=isBlue?"${THEME_COLORS.headerBlue}":(!isPortal?(t==="dark"?"${THEME_COLORS.customerDark}":"${THEME_COLORS.customerLight}"):(t==="dark"?"${THEME_COLORS.dark}":"${THEME_COLORS.light}"));var metas=document.querySelectorAll('meta[name="theme-color"]');var meta=metas[0];for(var i=1;i<metas.length;i++)metas[i].remove();if(!meta){meta=document.createElement("meta");meta.setAttribute("name","theme-color");document.head.appendChild(meta);}meta.setAttribute("content",color);}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        <AppShell driverHost={isDriverHost} merchantHost={isMerchantHost} serverTheme={theme}>{children}</AppShell>
      </body>
    </html>
  );
}
