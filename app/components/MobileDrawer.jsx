"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { DASHBOARD_URL } from "../lib/fares";

// Drawer sidebar khusus mobile: tombol hamburger ada di dalam topbar
// (di samping logo "Tinulung.").
// PENTING: .topbar memakai backdrop-filter, yang menjadi containing block
// bagi elemen position:fixed di dalamnya. Kalau drawer + overlay dirender
// di dalam header, keduanya terkurung setinggi topbar saja — drawer
// terpotong, overlay tidak menutupi header, dan scrollbar aneh muncul
// di tepi drawer. Karena itu drawer + overlay dirender lewat Portal
// ke document.body, supaya benar-benar fixed terhadap viewport.
export default function MobileDrawer({ nav }) {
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
          <div className="logo">
            Tinulung<span>.</span>
          </div>
          <button
            className="drawer-close"
            onClick={() => setOpen(false)}
            aria-label="Tutup menu"
          >
            ✕
          </button>
        </div>
        <div className="drawer-body">
          <div className="drawer-label">MENU</div>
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
          <Link
            href="/masuk"
            onClick={() => setOpen(false)}
            className={pathname === "/masuk" ? "active" : ""}
          >
            <span>◉</span> Masuk
          </Link>
          <Link
            href="/daftar"
            onClick={() => setOpen(false)}
            className={pathname === "/daftar" ? "active" : ""}
          >
            <span>✚</span> Daftar
          </Link>
          <div style={{ height: "1rem" }} />
          <a
            className="btn"
            href={DASHBOARD_URL}
            target="_blank"
            rel="noreferrer"
            style={{ margin: "0 0.5rem" }}
          >
            Pesan di Dashboard →
          </a>
          <p className="side-note">
            Satu akun Bakulanku × Tinulung — login Google, nama, dan dompet yang
            sama di toko dan di Tinulung.
          </p>
        </div>
      </aside>
    </>
  );

  return (
    <>
      <button
        className="hamburger-btn"
        onClick={() => setOpen(true)}
        aria-label="Buka menu"
        aria-expanded={open}
      >
        ☰
      </button>
      {mounted ? createPortal(drawer, document.body) : null}
    </>
  );
}
