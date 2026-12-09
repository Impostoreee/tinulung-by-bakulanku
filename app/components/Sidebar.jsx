"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DASHBOARD_URL } from "../lib/fares";
import BrandLogo from "./BrandLogo";

// Sidebar desktop (sticky, selalu terlihat di layar besar).
// Versi mobile memakai MobileDrawer di topbar, jadi sidebar ini
// tidak lagi merender tombol hamburger sendiri.
export default function Sidebar({ nav }) {
  const pathname = usePathname();
  return (
    <aside className="sidebar" id="sidebar">
      <BrandLogo variant="dark" />
      <div style={{ fontSize: "0.8rem", letterSpacing: "0.15em", color: "#8fa3d1", padding: "0.5rem 0.75rem" }}>MENU</div>
      {nav.map((n) => (
        <Link key={n.href} href={n.href} className={pathname === n.href ? "active" : ""}>
          <span>{n.icon}</span> {n.label}
        </Link>
      ))}
      <Link href="/masuk" className={pathname === "/masuk" ? "active" : ""}><span>◉</span> Masuk</Link>
      <Link href="/daftar" className={pathname === "/daftar" ? "active" : ""}><span>✚</span> Daftar</Link>
      <div style={{ height: "1rem" }} />
      <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer" style={{ margin: "0 0.5rem" }}>Pesan di Dashboard →</a>
      <p className="side-note">Satu akun Bakulanku × Tinulung — login Google, nama, dan dompet yang sama di toko dan di Tinulung.</p>
    </aside>
  );
}
