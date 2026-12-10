"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import BrandLogo from "./BrandLogo";
import { AuthMenuLinks } from "./AuthMenu";
import { useLanguage } from "./LanguageProvider";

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
        className={`drawer${open ? " open" : ""}`}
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
            ✕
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
            >
              <span>{n.icon}</span> {n.label}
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
        ☰
      </button>
      {mounted ? createPortal(drawer, document.body) : null}
    </>
  );
}
