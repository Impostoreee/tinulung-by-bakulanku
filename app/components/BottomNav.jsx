"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTinulungSession } from "./AuthMenu";
import ServiceIcon from "./ServiceIcon";

// Menu bawah Tinulung — 5 item floating pill (10 Des 2026, pola Gojek):
// Beranda, Aktivitas, Bayar (tengah, menonjol), Chat, Profil.
// Bar pill putih mengambang (rounded-full + bayangan), BUKAN bar navy
// gelap yang lama. Item aktif: latar pill abu-abu membulat + ikon/label
// BIRU Tinulung; tidak aktif: abu-abu gelap. Tombol tengah "Bayar":
// pill gradasi biru Bakulanku dengan ikon + label putih, ke Dompet.
// "Dompet" bukan lagi item menu bawah; "Akun" diganti label "Profil".
// Ikon berupa SVG inline (bukan emoji/simbol), sesuai doktrin
// design-doctrine.
const ITEMS = [
  { href: "/beranda", label: "Beranda", icon: "home" },
  { href: "/dashboard/aktivitas", label: "Aktivitas", icon: "activity" },
  { href: "/dashboard/dompet", label: "Bayar", icon: "wallet", center: true },
  { href: "/dashboard/chat", label: "Chat", icon: "chat" },
  { href: "/masuk", label: "Profil", icon: "user" },
];

export default function BottomNav() {
  const pathname = usePathname();
  const { session, ready } = useTinulungSession();
  // Auth-gated (10 Des 2026): menu bawah HANYA untuk pelanggan
  // yang sudah masuk — mekanisme sesi yang sama dengan header
  // (useTinulungSession). Tamu tidak pernah melihat pill ini di
  // halaman mana pun; sebelum sesi terbaca, sembunyikan juga
  // supaya tidak berkedip sesaat untuk tamu.
  if (!ready || !session) return null;
  // Sudah masuk: item kelima jadi "Profil" ke /dashboard/profil,
  // bukan "Masuk" lagi. Belum masuk: "Profil" ke /masuk.
  const items = ready && session
    ? [...ITEMS.slice(0, 4), { href: "/dashboard/profil", label: "Profil", icon: "user" }]
    : ITEMS;
  const isActive = (it) => {
    if (it.href === "/beranda") return pathname === "/beranda" || pathname === "/";
    if (it.href === "/dashboard/aktivitas") return pathname === "/dashboard/aktivitas";
    if (it.href === "/dashboard/dompet") return pathname === "/dashboard/dompet" || pathname.startsWith("/dashboard/dompet/");
    if (it.href === "/dashboard/chat") return pathname === "/dashboard/chat" || pathname.startsWith("/dashboard/chat/");
    if (it.href === "/dashboard/profil") {
      // Profil juga aktif di halaman yang dicapai dari Profil
      // (Keamanan, Alamat) dan di Beranda dashboard.
      return pathname === "/dashboard"
        || pathname === "/dashboard/profil"
        || pathname.startsWith("/dashboard/profil/")
        || pathname === "/dashboard/keamanan"
        || pathname === "/dashboard/alamat";
    }
    return pathname === it.href;
  };
  return (
    <nav className="bottomnav" aria-label="Menu bawah">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          className={[
            isActive(it) ? "active" : "",
            it.center ? "bn-pay" : "",
          ].filter(Boolean).join(" ")}
        >
          <span className="bn-icon" aria-hidden="true"><ServiceIcon name={it.icon} size={22} /></span>
          <span>{it.label}</span>
        </Link>
      ))}
    </nav>
  );
}
