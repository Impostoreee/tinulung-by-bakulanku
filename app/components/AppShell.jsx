"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Sidebar from "./Sidebar";
import MobileDrawer from "./MobileDrawer";
import BrandLogo from "./BrandLogo";
import BottomNav from "./BottomNav";
import AuthMenu from "./AuthMenu";

// Kerangka aplikasi — dipindah dari app/layout.jsx (10 Des 2026)
// supaya /masuk & /daftar bisa tampil TANPA chrome aplikasi
// (tanpa header, sidebar, dan menu bawah), seperti layar sambutan
// di referensi. Rute lain memakai kerangka penuh seperti biasa.
// BARE_ROUTES = rute yang tampil bersih; BottomNav sendiri juga
// hanya tampil bila ada sesi (lihat BottomNav.jsx).
const BARE_ROUTES = ["/masuk", "/daftar", "/dashboard/masuk", "/dashboard/daftar"];

export default function AppShell({ nav, children }) {
  const pathname = usePathname();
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
              <Link href="/layanan">Layanan</Link>
              <Link href="/kalkulator-tarif">Tarif</Link>
              <Link href="/wilayah-layanan">Wilayah</Link>
              <Link href="/tanya-jawab">FAQ</Link>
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
