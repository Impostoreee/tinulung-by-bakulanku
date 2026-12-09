import "./globals.css";
import Link from "next/link";
import Sidebar from "./components/Sidebar";
import MobileDrawer from "./components/MobileDrawer";
import BrandLogo from "./components/BrandLogo";
import SiteFooter from "./components/SiteFooter";
import BottomNav from "./components/BottomNav";
import { DASHBOARD_URL } from "./lib/fares";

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
  { href: "/form-pemesanan", label: "Form Pemesanan", icon: "✎" },
  { href: "/tanya-jawab", label: "Tanya Jawab", icon: "?" },
];

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body>
        <div className="shell">
          <Sidebar nav={NAV} />
          <div className="main">
            <header className="topbar">
              <MobileDrawer nav={NAV} />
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
              <a className="btn btn-ghost" href={`${DASHBOARD_URL}/masuk`}>Masuk</a>
              <a className="btn" href={`${DASHBOARD_URL}/daftar`}>Daftar</a>
            </header>
            <main className="content">{children}</main>
            <SiteFooter />
          </div>
        </div>
        <BottomNav />
      </body>
    </html>
  );
}
