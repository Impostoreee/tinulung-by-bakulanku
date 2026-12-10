"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import BrandLogo from "./BrandLogo";
import { AuthMenuLinks } from "./AuthMenu";
import { useLanguage } from "./LanguageProvider";

// Sidebar desktop (sticky, selalu terlihat di layar besar).
// Versi mobile memakai MobileDrawer di topbar, jadi sidebar ini
// tidak lagi merender tombol hamburger sendiri.
export default function Sidebar({ nav }) {
  const { t } = useLanguage();
  const pathname = usePathname();
  return (
    <aside className="sidebar" id="sidebar">
      <BrandLogo variant="dark" />
      <div style={{ fontSize: "0.8rem", letterSpacing: "0.15em", color: "#8fa3d1", padding: "0.5rem 0.75rem" }}>{t("dash.nav.menu")}</div>
      {nav.map((n) => (
        <Link key={n.href} href={n.href} className={pathname === n.href ? "active" : ""}>
          <span>{n.icon}</span> {n.label}
        </Link>
      ))}
      <AuthMenuLinks />
    </aside>
  );
}
