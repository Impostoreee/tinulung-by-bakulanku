import Link from "next/link";
import BrandLogo from "../components/BrandLogo";

const TABS = [
  { href: "/dashboard", label: "Beranda" },
  { href: "/dashboard/pesan", label: "Pesan" },
  { href: "/dashboard/pesanan", label: "Pesanan" },
  { href: "/dashboard/dompet", label: "Dompet" },
  { href: "/dashboard/profil", label: "Profil" },
];

export default function DashboardLayout({ children }) {
  return (
    <div className="dash">
      <div className="dash-head">
        <Link href="/dashboard" aria-label="Dashboard Tinulung — Beranda">
          <BrandLogo />
        </Link>
        <span className="badge">Dashboard Pelanggan</span>
      </div>
      <nav className="dash-tabs" aria-label="Menu dashboard">
        {TABS.map((t) => (
          <Link key={t.href} href={t.href}>{t.label}</Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
