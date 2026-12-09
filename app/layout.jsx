import "./globals.css";
import Link from "next/link";
import Sidebar from "./components/Sidebar";
import MobileDrawer from "./components/MobileDrawer";
import BrandLogo from "./components/BrandLogo";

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
              <Link className="btn btn-ghost" href="/masuk">Masuk</Link>
              <Link className="btn" href="/daftar">Daftar</Link>
            </header>
            <main className="content">{children}</main>
            <footer className="footer">
              <p>© 2026 Tinulung · by Bakulanku. T-Bike, T-Car, T-Delivere &amp; T-Food — Karesidenan Madiun.</p>
              <p>
                <Link href="/layanan">Layanan</Link> · <Link href="/kalkulator-tarif">Kalkulator tarif</Link> ·{" "}
                <Link href="/wilayah-layanan">Wilayah</Link> ·{" "}
                <a href="https://bakulanku.web.id" target="_blank" rel="noreferrer">Toko Bakulanku ↗</a> ·{" "}
                <a href="https://ordertinulung.bakulanku.web.id" target="_blank" rel="noreferrer">Dashboard pelanggan ↗</a>
              </p>
            </footer>
          </div>
        </div>
        <nav className="bottomnav">
          <Link href="/beranda">⌂<span>Beranda</span></Link>
          <Link href="/layanan">▦<span>Layanan</span></Link>
          <Link href="/pesan-cepat">◎<span>Pesan</span></Link>
          <Link href="/kalkulator-tarif">▤<span>Tarif</span></Link>
          <Link href="/masuk">◉<span>Masuk</span></Link>
        </nav>
      </body>
    </html>
  );
}
