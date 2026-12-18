"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTinulungSession } from "./AuthMenu";
import { useLanguage } from "./LanguageProvider";
import ServiceIcon from "./ServiceIcon";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";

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
// Lencana belum dibaca di Chat (rebuild monokrom 18 Des 2026):
// jumlah unread_count ASLI dari GET /orders/chat-list (maks 100
// percakapan terbaru). Disegarkan saat pindah halaman, tiap 30
// detik saat tab terlihat, dan seketika sesudah OrderChat
// menandai pesan terbaca (event tinulung-chat-read) — lencana
// hilang begitu chat dibuka, bukan menunggu polling.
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
  const [chatUnread, setChatUnread] = useState(0);
  const unreadFetchRef = useRef(false);
  useEffect(() => {
    if (!ready || !session) { setChatUnread(0); return undefined; }
    let cancelled = false;
    const refresh = async () => {
      if (unreadFetchRef.current || document.hidden) return;
      unreadFetchRef.current = true;
      const r = await apiFetch("/orders/chat-list?page=1&limit=100", {
        headers: customerHeaders(),
      });
      unreadFetchRef.current = false;
      if (cancelled || !r.ok) return;
      const list = Array.isArray(r.data?.conversations) ? r.data.conversations : [];
      setChatUnread(list.reduce((sum, c) => sum + (Number(c.unread_count) || 0), 0));
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("tinulung-chat-read", refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("tinulung-chat-read", refresh);
    };
  }, [ready, session, pathname]);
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
          aria-label={
            it.href === "/dashboard/chat" && chatUnread > 0
              ? `${t(it.label)} — ${t("dash.chatInbox.unread").replace("{n}", String(chatUnread))}`
              : undefined
          }
        >
          <span className="bn-icon" aria-hidden="true" style={{ position: "relative" }}>
            <ServiceIcon name={it.icon} size={22} />
            {it.href === "/dashboard/chat" && chatUnread > 0 && (
              <span
                style={{
                  position: "absolute", top: -7, right: -10,
                  minWidth: 18, height: 18, padding: "0 5px",
                  borderRadius: 999, background: "var(--rb-cta, #111111)",
                  color: "var(--rb-on-cta, #ffffff)",
                  fontSize: "0.65rem", fontWeight: 700, lineHeight: "18px",
                  textAlign: "center",
                }}
              >
                {chatUnread > 99 ? "99+" : chatUnread}
              </span>
            )}
          </span>
          <span className="bn-label">{t(it.label)}</span>
          <span className="bn-dot" aria-hidden="true" />
        </Link>
      ))}
      </nav>
    </>
  );
}
