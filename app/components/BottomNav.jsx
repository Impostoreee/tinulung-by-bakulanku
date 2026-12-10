"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTinulungSession } from "./AuthMenu";
import ServiceIcon from "./ServiceIcon";

// Menu bawah Tinulung — 5 item seperti di pratinjau gaya Gojek:
// Beranda, Layanan, Pesanan, Dompet, Akun. Bar navy gelap solid
// menempel di bawah, 5 kolom sama lebar, ikon di atas + label kecil
// di bawah, item aktif biru terang tebal, sisanya abu-abu kebiruan
// redup, tanpa tombol tengah yang menonjol dan tanpa badge.
// Ikon berupa SVG inline (bukan emoji/simbol), sesuai doktrin
// design-doctrine.
const ITEMS = [
  { href: "/beranda", label: "Beranda", icon: "home" },
  { href: "/layanan", label: "Layanan", icon: "grid" },
  { href: "/dashboard/pesanan", label: "Pesanan", icon: "receipt" },
  { href: "/dashboard/dompet", label: "Dompet", icon: "wallet" },
  { href: "/masuk", label: "Akun", icon: "user" },
];

export default function BottomNav() {
  const pathname = usePathname();
  const { session, ready } = useTinulungSession();
  // Sudah masuk: item kelima jadi "Akun" ke Profil, bukan "Masuk" lagi.
  const items = ready && session
    ? [...ITEMS.slice(0, 4), { href: "/dashboard/profil", label: "Akun", icon: "user" }]
    : ITEMS;
  const isActive = (it) =>
    pathname === it.href ||
    (it.href === "/beranda" && pathname === "/") ||
    (it.href.startsWith("/dashboard/") && pathname.startsWith(it.href));
  return (
    <nav className="bottomnav" aria-label="Menu bawah">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          className={isActive(it) ? "active" : ""}
        >
          <span className="bn-icon" aria-hidden="true"><ServiceIcon name={it.icon} size={22} /></span>
          <span>{it.label}</span>
        </Link>
      ))}
    </nav>
  );
}
