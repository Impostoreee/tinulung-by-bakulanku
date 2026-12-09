"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Menu bawah Tinulung — item tetap milik Tinulung, hanya GAYA yang
// meniru menu bawah Bakulanku: bar navy gelap solid menempel di bawah,
// 5 kolom sama lebar, ikon di atas + label kecil di bawah, item aktif
// biru terang tebal, sisanya abu-abu kebiruan redup, tanpa tombol
// tengah yang menonjol dan tanpa badge.
const ITEMS = [
  { href: "/beranda", label: "Beranda", icon: "⌂" },
  { href: "/layanan", label: "Layanan", icon: "▦" },
  { href: "/pesan-cepat", label: "Pesan", icon: "◎" },
  { href: "/kalkulator-tarif", label: "Tarif", icon: "▤" },
  { href: "/masuk", label: "Masuk", icon: "◉" },
];

export default function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="bottomnav" aria-label="Menu bawah">
      {ITEMS.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          className={pathname === it.href || (pathname === "/" && it.href === "/beranda") ? "active" : ""}
        >
          <span className="bn-icon" aria-hidden="true">{it.icon}</span>
          <span>{it.label}</span>
        </Link>
      ))}
    </nav>
  );
}
