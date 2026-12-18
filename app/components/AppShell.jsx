"use client";

import { useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import BrandLogo from "./BrandLogo";
import { useTinulungSession } from "./useTinulungSession";
import { LanguageProvider, useLanguage } from "./LanguageProvider";
import { ThemeProvider } from "./ThemeProvider";

// PERFORMA (12 Des 2026): chrome pelanggan (sidebar/drawer/menu
// bawah/header akun) + kamus bahasa lengkap hanya dimuat dinamis
// untuk rute pelanggan. Portal driver/merchant/admin tampil tanpa
// chrome itu, jadi bundle-nya tidak lagi ikut terunduh driver
// (sebelumnya ±300 KB kamus + chrome di setiap halaman portal).
const Sidebar = dynamic(() => import("./Sidebar"));
const MobileDrawer = dynamic(() => import("./MobileDrawer"));
const BottomNav = dynamic(() => import("./BottomNav"));
const AuthMenu = dynamic(() => import("./AuthMenu"));
const FullLanguageProvider = dynamic(() => import("./FullLanguageProvider"));

// Kerangka aplikasi — dipindah dari app/layout.jsx (10 Des 2026)
// supaya /masuk & /daftar bisa tampil TANPA chrome aplikasi
// (tanpa header, sidebar, dan menu bawah), seperti layar sambutan
// di referensi. Rute lain memakai kerangka penuh seperti biasa.
// BARE_ROUTES = rute yang tampil bersih; BottomNav sendiri juga
// hanya tampil bila ada sesi (lihat BottomNav.jsx).
// Portal driver (Andrea, 11 Des 2026) juga tanpa chrome: di
// subdomain driver.tinulung.web.id (prop driverHost dari layout,
// dibaca dari header Host server) maupun di /driver* domain
// utama — layar penuh berisi masuk & daftar saja, tanpa header
// pelanggan, sidebar, atau menu bawah.
// Portal merchant (Batch A T Merchant, 11 Des 2026) pola yang sama:
// subdomain merchant.tinulung.web.id (prop merchantHost) maupun
// /merchant* domain utama tampil tanpa chrome pelanggan.
const BARE_ROUTES = ["/masuk", "/daftar", "/dashboard/masuk", "/dashboard/daftar"];

function AppShellInner({ nav, driverHost, merchantHost, children }) {
  const pathname = usePathname();
  const { t } = useLanguage();
  const { session, ready: sessionReady } = useTinulungSession();
  const isDriver =
    driverHost || pathname === "/driver" || pathname.startsWith("/driver/");
  const isMerchant =
    merchantHost || pathname === "/merchant" || pathname.startsWith("/merchant/");
  const isMerchantLanding =
    (merchantHost && pathname === "/") || pathname === "/merchant";
  const isDriverLanding =
    (driverHost && pathname === "/") || pathname === "/driver";
  const isDriverDashboard =
    (driverHost && pathname === "/dashboard") ||
    pathname === "/driver/dashboard";
  // Kunci karet Safari di portal driver (Andrea 11 Des 2026): halaman
  // layar penuh (landing + dashboard) ditandai drv-locked — body
  // fixed + overflow hidden, jadi halaman tidak bisa digerakkan
  // naik-turun; area gulir di dalamnya tetap jalan (lihat
  // app/features.css). Halaman masuk/daftar/dokumen ditandai
  // drv-scroll — main.content jadi satu-satunya area gulir.
  useEffect(() => {
    const root = document.documentElement;
    const locked = isDriver && (isDriverLanding || isDriverDashboard);
    const scroll = isDriver && !locked;
    root.classList.toggle("drv-locked", locked);
    root.classList.toggle("drv-scroll", scroll);
    return () => { root.classList.remove("drv-locked", "drv-scroll"); };
  }, [isDriver, isDriverLanding, isDriverDashboard]);
  if (BARE_ROUTES.includes(pathname)) {
    return <div className="rb-customer"><main className="content content-auth">{children}</main></div>;
  }
  if (isDriver) {
    // Beranda portal driver (Andrea, 11 Des 2026): HANYA kartu
    // sambutan, layar penuh — tanpa pembungkus .content supaya
    // hero 100dvh benar-benar selebar + setinggi layar.
    // Dashboard driver (Andrea, 11 Des 2026): home gaya Grab —
    // peta full-screen, jadi tanpa .content juga.
    if (isDriverLanding || isDriverDashboard) return <>{children}</>;
    return <main className="content">{children}</main>;
  }
  if (isMerchant) {
    // Beranda portal merchant: kartu sambutan layar penuh, tanpa
    // pembungkus .content (pola landing driver). Halaman daftar/
    // masuk/dashboard memakai .content biasa — tanpa header
    // pelanggan, sidebar, atau menu bawah.
    if (isMerchantLanding) return <>{children}</>;
    return <main className="content">{children}</main>;
  }
  // Halaman pesan (/pesan-cepat) tampil full-screen ala Gojek
  // (Andrea 11 Des 01:58 WIB): tanpa header, sidebar, dan menu
  // bawah — peta jadi background penuh, alamat jemput/tujuan
  // pindah ke kartu di atas peta. Navigasi kembali ditangani
  // wizard sendiri (tombol kembali di peta + langkah 1).
  // Halaman admin (/admin*) juga tanpa chrome pelanggan
  // (Andrea 11 Des 02:21 WIB): AdminShell sendiri yang jadi
  // kerangka dashboard ala Bakulanku (sidebar + header + KPI),
  // supaya tidak ada sidebar pelanggan + sidebar admin ganda.
  // Lebar konten admin lebih lega (1280px, ala Modernize).
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  // T-Food (Andrea 11 Des 23:02 + 23:13 WIB): semua layar /t-food*
  // tampil layar penuh seperti pratinjau — TANPA menu bawah,
  // header, dan sidebar. Kembali lewat tombol di header T-Food.
  const isTFood = pathname === "/t-food" || pathname.startsWith("/t-food/");
  // T-Delivere (Andrea 11 Des 23:57 WIB): sama seperti T-Food,
  // semua layar /t-delivere* layar penuh TANPA menu bawah/header/
  // sidebar, 100% pratinjau. Kembali lewat tombol di layar sendiri.
  const isTDelivere = pathname === "/t-delivere" || pathname.startsWith("/t-delivere/");
  // T-Bike/T-Car (Andrea 12 Des 12:45 WIB): sama seperti T-Food/
  // T-Delivere, semua layar /t-bike* layar penuh TANPA menu bawah/
  // header/sidebar, 100% pratinjau.
  const isTBike = pathname === "/t-bike" || pathname.startsWith("/t-bike/");
  const hideChrome = pathname === "/pesan-cepat" || isAdmin || isTFood || isTDelivere || isTBike;
  // Header dalam aplikasi DIHILANGKAN (Andrea 11 Des 17:50 + 17:55
  // WIB, Kelompok F): halaman sesudah login tampil seperti aplikasi,
  // bukan web — topbar lama (hamburger + logo + nav + nama/chip
  // saldo) tidak tampil di /beranda (header gradasi BerandaHome
  // adalah headernya sendiri) dan di /dashboard + semua
  // /dashboard/* (Aktivitas, Dompet, Chat, Profil, Promo, Alamat,
  // Keamanan, Layanan, Pesan). Wizard /pesan-cepat sudah tanpa
  // chrome lewat hideChrome di atas; /masuk & /daftar bersih lewat
  // BARE_ROUTES. Tidak ada fungsi yang hilang: navigasi lewat menu
  // bawah (Beranda/Aktivitas/Bayar/Chat/Profil), saldo lewat kartu
  // Beranda + Dompet, Keluar hanya di Profil (sudah begitu sejak
  // 10 Des). Halaman info publik yang dulu dicapai lewat drawer:
  // Tarif/Wilayah/Bantuan dari Beranda -> Lainnya (/dashboard/
  // layanan), FAQ/Ketentuan/Privasi dari Profil, dan daftar lengkap
  // Layanan/Tarif/Wilayah/Cara Pesan/FAQ sebagai baris di /dashboard.
  // Sidebar desktop DIPERTAHANKAN (di HP display:none; menu bawah
  // hanya tampil <=900px, jadi desktop tetap butuh navigasi).
  // Halaman info publik (/, /layanan, /kalkulator-tarif, /wilayah-
  // layanan, /cara-pesan, /tanya-jawab*, /ketentuan-layanan,
  // /kebijakan-privasi, /lacak/*): TAMU memakai header ramping gaya
  // referensi (.topbar--ref di ui-trip.css) — logo wordmark titik
  // biru tetap, Masuk pill gradasi — supaya tetap ada jalan
  // masuk/daftar. Pelanggan yang SUDAH MASUK tidak lagi melihat
  // header logo itu di halaman mana pun (Andrea 11 Des 19:15 WIB:
  // halaman dari Profil > Layanan/Lainnya dibuka satu per satu
  // masih berheader Tinulung): cukup judul halaman + chip kembali
  // (PublicPageHead / hl-head / kl-head) + menu bawah, seperti
  // aplikasi. Sesi dibaca dari localStorage (useTinulungSession,
  // mekanisme yang sama dengan BottomNav); sebelum sesi terbaca
  // topbar ditahan supaya pelanggan masuk tidak melihat header
  // berkedip — tamu melihatnya muncul sesaat sesudah mount.
  const hideTopbar =
    pathname === "/beranda" ||
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    !sessionReady ||
    Boolean(session);
  return (
    <div className="rb-customer">
      <div className="shell">
        {!hideChrome && <Sidebar nav={nav} />}
        <div className="main">
          {!hideChrome && !hideTopbar && (
          <header className="topbar topbar--ref">
            <MobileDrawer nav={nav} />
            <Link href="/beranda" className="brand-link" aria-label="Tinulung — Beranda">
              <BrandLogo priority />
            </Link>
            <nav>
              <Link href="/layanan" className={pathname === "/layanan" ? "active" : ""} aria-current={pathname === "/layanan" ? "page" : undefined}>{t("common.nav.services")}</Link>
              <Link href="/kalkulator-tarif" className={pathname === "/kalkulator-tarif" ? "active" : ""} aria-current={pathname === "/kalkulator-tarif" ? "page" : undefined}>{t("common.nav.fares")}</Link>
              <Link href="/wilayah-layanan" className={pathname === "/wilayah-layanan" ? "active" : ""} aria-current={pathname === "/wilayah-layanan" ? "page" : undefined}>{t("common.nav.area")}</Link>
              <Link href="/tanya-jawab" className={pathname.startsWith("/tanya-jawab") ? "active" : ""} aria-current={pathname.startsWith("/tanya-jawab") ? "page" : undefined}>{t("common.nav.faqShort")}</Link>
            </nav>
            <span className="spacer" />
            <AuthMenu />
          </header>
          )}
          <main className={`content${hideChrome ? " content-booking" : ""}${isAdmin ? " content-admin" : ""}`}>{children}</main>
        </div>
      </div>
      {!hideChrome && <BottomNav />}
    </div>
  );
}

// LanguageProvider + ThemeProvider membungkus SELURUH isi — termasuk
// cabang BARE_ROUTES /masuk & /daftar — supaya useLanguage() dan
// useTheme() tersedia di semua rute (i18n Tinulung, 10 Des 2026;
// tema terang/malam, 11 Des 2026).
// Kerangka portal (driver/merchant/admin): tanpa chrome pelanggan,
// tanpa hook sesi pelanggan (tidak ada fetch sinkronisasi sesi
// pelanggan di portal), bahasa provider ringan. Pembungkus persis
// cabang portal AppShellInner sebelumnya.
function PortalShellInner({ driverHost, merchantHost, children }) {
  const pathname = usePathname();
  const isDriver =
    driverHost || pathname === "/driver" || pathname.startsWith("/driver/");
  const isMerchant =
    merchantHost || pathname === "/merchant" || pathname.startsWith("/merchant/");
  const isMerchantLanding =
    (merchantHost && pathname === "/") || pathname === "/merchant";
  const isDriverLanding =
    (driverHost && pathname === "/") || pathname === "/driver";
  const isDriverDashboard =
    (driverHost && pathname === "/dashboard") ||
    pathname === "/driver/dashboard";
  // Kunci karet Safari portal driver — sama seperti AppShellInner.
  useEffect(() => {
    const root = document.documentElement;
    const locked = isDriver && (isDriverLanding || isDriverDashboard);
    const scroll = isDriver && !locked;
    root.classList.toggle("drv-locked", locked);
    root.classList.toggle("drv-scroll", scroll);
    return () => { root.classList.remove("drv-locked", "drv-scroll"); };
  }, [isDriver, isDriverLanding, isDriverDashboard]);
  if (isDriver) {
    if (isDriverLanding || isDriverDashboard) return <>{children}</>;
    return <main className="content">{children}</main>;
  }
  if (isMerchant) {
    if (isMerchantLanding) return <>{children}</>;
    return <main className="content">{children}</main>;
  }
  // Admin: struktur shell lama tanpa sidebar/menu bawah pelanggan.
  return (
    <div className="shell">
      <div className="main">
        <main className="content content-admin">{children}</main>
      </div>
    </div>
  );
}

export default function AppShell({ nav, driverHost, merchantHost, serverTheme = "light", children }) {
  const pathname = usePathname();
  const isPortal =
    driverHost ||
    merchantHost ||
    pathname === "/driver" || pathname.startsWith("/driver/") ||
    pathname === "/merchant" || pathname.startsWith("/merchant/") ||
    pathname === "/admin" || pathname.startsWith("/admin/");
  if (isPortal) {
    return (
      <LanguageProvider>
        <ThemeProvider serverTheme={serverTheme}>
          <PortalShellInner driverHost={driverHost} merchantHost={merchantHost}>{children}</PortalShellInner>
        </ThemeProvider>
      </LanguageProvider>
    );
  }
  return (
    <FullLanguageProvider>
      <ThemeProvider serverTheme={serverTheme}>
        <AppShellInner nav={nav} driverHost={driverHost} merchantHost={merchantHost}>{children}</AppShellInner>
      </ThemeProvider>
    </FullLanguageProvider>
  );
}
