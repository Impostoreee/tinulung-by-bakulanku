"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import MobileDrawer from "./MobileDrawer";
import BrandLogo from "./BrandLogo";
import BottomNav from "./BottomNav";
import AuthMenu from "./AuthMenu";
import { LanguageProvider, useLanguage } from "./LanguageProvider";
import { ThemeProvider } from "./ThemeProvider";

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
    return <main className="content content-auth">{children}</main>;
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
  const hideChrome = pathname === "/pesan-cepat" || isAdmin;
  // Beranda (penyelarasan Figma 11 Des 2026, Kelompok D): header
  // gradasi BerandaHome (sapaan + lokasi + avatar + pill pencarian)
  // adalah header halamannya sendiri, jadi topbar global (drawer +
  // logo + nav + AuthMenu) di atasnya dobel dan menyimpang dari
  // desain. Sembunyikan HANYA topbar khusus /beranda — sidebar
  // (desktop; di HP memang sudah display:none), menu bawah, dan
  // tema tidak berubah, halaman lain tidak terpengaruh. Akses yang
  // pindah: avatar Beranda -> Profil/Masuk, kartu saldo -> Dompet;
  // tautan info (Layanan/Tarif/Wilayah/FAQ) tetap ada di halaman
  // lain + drawer/sidebar di sana.
  const hideTopbar = pathname === "/beranda";
  return (
    <>
      <div className="shell">
        {!hideChrome && <Sidebar nav={nav} />}
        <div className="main">
          {!hideChrome && !hideTopbar && (
          <header className="topbar">
            <MobileDrawer nav={nav} />
            <Link href="/beranda" className="brand-link" aria-label="Tinulung — Beranda">
              <BrandLogo priority />
            </Link>
            <nav>
              <Link href="/layanan">{t("common.nav.services")}</Link>
              <Link href="/kalkulator-tarif">{t("common.nav.fares")}</Link>
              <Link href="/wilayah-layanan">{t("common.nav.area")}</Link>
              <Link href="/tanya-jawab">{t("common.nav.faqShort")}</Link>
            </nav>
            <span className="spacer" />
            <AuthMenu />
          </header>
          )}
          <main className={`content${hideChrome ? " content-booking" : ""}${isAdmin ? " content-admin" : ""}`}>{children}</main>
        </div>
      </div>
      {!hideChrome && <BottomNav />}
    </>
  );
}

// LanguageProvider + ThemeProvider membungkus SELURUH isi — termasuk
// cabang BARE_ROUTES /masuk & /daftar — supaya useLanguage() dan
// useTheme() tersedia di semua rute (i18n Tinulung, 10 Des 2026;
// tema terang/malam, 11 Des 2026).
export default function AppShell({ nav, driverHost, merchantHost, serverTheme = "light", children }) {
  return (
    <LanguageProvider>
      <ThemeProvider serverTheme={serverTheme}>
        <AppShellInner nav={nav} driverHost={driverHost} merchantHost={merchantHost}>{children}</AppShellInner>
      </ThemeProvider>
    </LanguageProvider>
  );
}
