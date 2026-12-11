"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import BrandLogo from "./BrandLogo";
import { AuthMenuLinks } from "./AuthMenu";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";

// Ikon SVG per tujuan drawer (menggantikan glif teks dari NAV di
// layout.jsx — no-emoji/glif sebagai ikon UI). Drawer kini hanya
// tampil di header halaman publik; rute dalam aplikasi tanpa
// topbar (AppShell.jsx, Kelompok F 11 Des 2026).
const DRAWER_ICON = {
  "/beranda": "home",
  "/pesan-cepat": "bolt",
  "/layanan": "grid",
  "/kalkulator-tarif": "receipt",
  "/wilayah-layanan": "pin",
  "/cara-pesan": "check",
  "/tanya-jawab": "help",
};

// Drawer sidebar khusus mobile: tombol hamburger ada di dalam topbar
// (di samping logo "Tinulung.").
// PENTING: .topbar memakai backdrop-filter, yang menjadi containing block
// bagi elemen position:fixed di dalamnya. Kalau drawer + overlay dirender
// di dalam header, keduanya terkurung setinggi topbar saja — drawer
// terpotong, overlay tidak menutupi header, dan scrollbar aneh muncul
// di tepi drawer. Karena itu drawer + overlay dirender lewat Portal
// ke document.body, supaya benar-benar fixed terhadap viewport.
export default function MobileDrawer({ nav }) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open ]);

  const drawer = (
    <>
      {open && (
        <div
          className="drawer-overlay"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className={`drawer drawer--ref${open ? " open" : ""}`}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="drawer-head">
          <BrandLogo variant="dark" />
          <button
            className="drawer-close"
            onClick={() => setOpen(false)}
            aria-label={t("dash.nav.closeMenu")}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="drawer-body">
          <div className="drawer-label">{t("dash.nav.menu")}</div>
          {nav.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              onClick={() => setOpen(false)}
              className={pathname === n.href ? "active" : ""}
              aria-current={pathname === n.href ? "page" : undefined}
            >
              <span className="drawer-ico" aria-hidden="true">
                <ServiceIcon name={DRAWER_ICON[n.href] || "grid"} size={20} />
              </span>{" "}
              {n.label}
            </Link>
          ))}
          <AuthMenuLinks onNavigate={() => setOpen(false)} />
        </div>
      </aside>
    </>
  );

  return (
    <>
      <button
        className="hamburger-btn"
        onClick={() => setOpen(true)}
        aria-label={t("dash.nav.openMenu")}
        aria-expanded={open}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      {mounted ? createPortal(drawer, document.body) : null}
    </>
  );
}
