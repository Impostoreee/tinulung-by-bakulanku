"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { DASHBOARD_URL } from "../lib/fares";

export default function Sidebar({ nav }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="hamburger" onClick={() => setOpen(true)} aria-label="Buka menu">☰</button>
      <aside className={`sidebar${open ? " open" : ""}`} id="sidebar">
        <div className="logo">Tinulung<span>.</span></div>
        <button className="hamburger" onClick={() => setOpen(false)} aria-label="Tutup menu" style={{ color: "#fff", alignSelf: "flex-end" }}>✕ Tutup menu</button>
        <div style={{ fontSize: "0.8rem", letterSpacing: "0.15em", color: "#8fa3d1", padding: "0.5rem 0.75rem" }}>MENU</div>
        {nav.map((n) => (
          <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className={pathname === n.href ? "active" : ""}>
            <span>{n.icon}</span> {n.label}
          </Link>
        ))}
        <Link href="/masuk" onClick={() => setOpen(false)} className={pathname === "/masuk" ? "active" : ""}><span>◉</span> Masuk</Link>
        <Link href="/daftar" onClick={() => setOpen(false)} className={pathname === "/daftar" ? "active" : ""}><span>✚</span> Daftar</Link>
        <div style={{ height: "1rem" }} />
        <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer" style={{ margin: "0 0.5rem" }}>Pesan di Dashboard →</a>
        <p className="side-note">Satu akun Bakulanku × Tinulung — login Google, nama, dan dompet yang sama di toko dan di Tinulung.</p>
      </aside>
    </>
  );
}
