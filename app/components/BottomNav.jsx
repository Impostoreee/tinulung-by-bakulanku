"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTinulungSession } from "./AuthMenu";
import ServiceIcon from "./ServiceIcon";

// Menu bawah Tinulung — item tetap milik Tinulung, hanya GAYA yang
// meniru menu bawah Bakulanku: bar navy gelap solid menempel di bawah,
// 5 kolom sama lebar, ikon di atas + label kecil di bawah, item aktif
// biru terang tebal, sisanya abu-abu kebiruan redup, tanpa tombol
// tengah yang menonjol dan tanpa badge. Ikon berupa SVG inline
// (bukan emoji/simbol), sesuai doktrin design-doctrine.
const ITEMS = [
  { href: "/beranda", label: "Beranda", icon: "home" },
  { href: "/layanan", label: "Layanan", icon: "grid" },
  { href: "/pesan-cepat", label: "Pesan", icon: "pin" },
  { href: "/kalkulator-tarif", label: "Tarif", icon: "tag" },
  { href: "/masuk", label: "Masuk", icon: "user" },
];

export default function BottomNav() {
  const pathname = usePathname();
  const { session, ready } = useTinulungSession();
  // Sudah masuk: item kelima jadi "Akun" ke Profil, bukan "Masuk" lagi.
  const items = ready && session
    ? [...ITEMS.slice(0, 4), { href: "/dashboard/profil", label: "Akun", icon: "user" }]
    : ITEMS;
  return (
    <nav className="bottomnav" aria-label="Menu bawah">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          className={pathname === it.href || (pathname === "/" && it.href === "/beranda") ? "active" : ""}
        >
          <span className="bn-icon" aria-hidden="true"><ServiceIcon name={it.icon} size={22} /></span>
          <span>{it.label}</span>
        </Link>
      ))}
    </nav>
  );
}
