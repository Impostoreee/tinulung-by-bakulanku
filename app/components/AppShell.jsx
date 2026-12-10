"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import MobileDrawer from "./MobileDrawer";
import BrandLogo from "./BrandLogo";
import BottomNav from "./BottomNav";
import AuthMenu from "./AuthMenu";
import { LanguageProvider, useLanguage } from "./LanguageProvider";

// Kerangka aplikasi — dipindah dari app/layout.jsx (10 Des 2026)
// supaya /masuk & /daftar bisa tampil TANPA chrome aplikasi
// (tanpa header, sidebar, dan menu bawah), seperti layar sambutan
// di referensi. Rute lain memakai kerangka penuh seperti biasa.
// BARE_ROUTES = rute yang tampil bersih; BottomNav sendiri juga
// hanya tampil bila ada sesi (lihat BottomNav.jsx).
const BARE_ROUTES = ["/masuk", "/daftar", "/dashboard/masuk", "/dashboard/daftar"];

function AppShellInner({ nav, children }) {
  const pathname = usePathname();
  const { t } = useLanguage();
  if (BARE_ROUTES.includes(pathname)) {
    return <main className="content content-auth">{children}</main>;
  }
  return (
    <>
      <div className="shell">
        <Sidebar nav={nav} />
        <div className="main">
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
          <main className="content">{children}</main>
        </div>
      </div>
      <BottomNav />
    </>
  );
}

// LanguageProvider membungkus SELURUH isi — termasuk cabang
// BARE_ROUTES /masuk & /daftar — supaya useLanguage() tersedia
// di semua rute (i18n Tinulung, 10 Des 2026).
export default function AppShell({ nav, children }) {
  return (
    <LanguageProvider>
      <AppShellInner nav={nav}>{children}</AppShellInner>
    </LanguageProvider>
  );
}
