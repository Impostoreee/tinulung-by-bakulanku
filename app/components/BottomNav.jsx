"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTinulungSession } from "./AuthMenu";
import { useLanguage } from "./LanguageProvider";
import ServiceIcon from "./ServiceIcon";

// Menu bawah Tinulung — 5 item floating pill:
// Beranda, Aktivitas, Bayar, Chat, Profil.
// Bar pill putih mengambang (rounded-full + bayangan lembut).
// HANYA tab aktif yang menonjol: tint pill biru muda + ikon/label
// BIRU Tinulung + garis indikator gradasi di bawah label; tab
// tidak aktif ikon+label abu tanpa latar. Bayar diperlakukan
// sama seperti tab lain (perbaikan screenshot Andrea 11 Des 2026
// 18:33 WIB: pill gradasi biru permanen di Bayar membuat dua tab
// tampak aktif bersamaan). Label 10px, ikon 22px (ui-trip.css).
// "Dompet" bukan lagi item menu bawah; "Akun" diganti label "Profil".
// Ikon berupa SVG inline (bukan emoji/simbol), sesuai doktrin
// design-doctrine.
// Lencana belum dibaca di Chat TIDAK ditambah: komponen ini tidak
// punya data unread (hanya halaman Chat yang memuat inbox), dan
// fetch baru khusus lencana tidak dibuat — jangan karang angka.
const ITEMS = [
  { href: "/beranda", label: "dash.nav.home", icon: "home" },
  { href: "/dashboard/aktivitas", label: "dash.nav.activity", icon: "activity" },
  { href: "/dashboard/dompet", label: "dash.nav.pay", icon: "wallet" },
  { href: "/dashboard/chat", label: "dash.nav.chat", icon: "chat" },
  { href: "/masuk", label: "dash.nav.profile", icon: "user" },
];

export default function BottomNav() {
  const { t } = useLanguage();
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
    ? [...ITEMS.slice(0, 4), { href: "/dashboard/profil", label: "dash.nav.profile", icon: "user" }]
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
    <>
      {/* Lapisan batas bawah (Andrea 11 Des 2026 18:37 WIB):
          konten yang menggulir ke belakang area menu bawah harus
          memudar + blur, tidak terbaca — menu bawah jadi batas
          bawah layar seperti aplikasi. Lapisan ini tidak menangkap
          sentuhan; hanya pill-nya yang bisa diketuk. */}
      <div className="bottomnav-backdrop" aria-hidden="true" />
      <nav className="bottomnav" aria-label={t("dash.nav.menuLabel")}>
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          className={isActive(it) ? "active" : undefined}
          aria-current={isActive(it) ? "page" : undefined}
        >
          <span className="bn-icon" aria-hidden="true"><ServiceIcon name={it.icon} size={22} /></span>
          <span className="bn-label">{t(it.label)}</span>
          <span className="bn-dot" aria-hidden="true" />
        </Link>
      ))}
      </nav>
    </>
  );
}
