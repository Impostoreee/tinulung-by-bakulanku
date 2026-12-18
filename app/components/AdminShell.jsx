"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AdminPinGate from "./AdminPinGate";
import LanguageSheet from "./LanguageSheet";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";
import { tAdmin } from "../lib/i18n/admin";

// Shell dashboard admin (Andrea 11 Des 2026): sidebar kiri (menu admin
// + portal driver) + header (bahasa + keluar) + area konten. Di HP
// sidebar jadi drawer (tombol ☰ di header). Tampilan ala Modernize
// (AdminMart): sidebar putih full-height, kartu putih datar, ubin
// statistik pastel, grafik biru. Dipakai semua halaman /admin.
// Gerbang PIN tetap di AdminPinGate: sebelum login, yang tampil
// hanya kartu PIN (tanpa sidebar/header).
const NAV = [
  { href: "/admin", icon: "grid", key: "adm.nav.summary" },
  { href: "/admin/orders", icon: "receipt", key: "adm.nav.orders" },
  { href: "/admin/drivers", icon: "users", key: "adm.nav.drivers" },
  { href: "/admin/driver-balances", icon: "wallet", key: "adm.nav.driverBalances" },
  { href: "/admin/payouts", icon: "history", key: "adm.nav.payouts" },
  // Penarikan pelanggan (11 Des 2026): label lokal id/en di sini,
  // bukan kunci baru di app/lib/i18n/admin.js.
  { href: "/admin/customer-payouts", icon: "wallet", label: { id: "Penarikan Pelanggan", en: "Customer Payouts" } },
  // Verifikasi merchant T Merchant: label lokal id/en, pola sama.
  { href: "/admin/merchants", icon: "briefcase", label: { id: "Verifikasi Merchant", en: "Merchant Verification" } },
  { href: "/admin/merchant-balances", icon: "wallet", key: "adm.nav.merchantBalances" },
  { href: "/admin/merchant-payouts", icon: "history", key: "adm.nav.merchantPayouts" },
  // Moderasi ulasan warung (Batch F Fase 3): label lokal id/en.
  { href: "/admin/merchant-reviews", icon: "activity", label: { id: "Ulasan Warung", en: "Eatery Reviews" } },
  { href: "/admin/customers", icon: "user", key: "adm.nav.customers" },
  { href: "/admin/reports", icon: "activity", key: "adm.nav.reports" },
  { href: "/admin/tariff", icon: "tag", key: "adm.nav.tariff" },
  { href: "/admin/sos", icon: "shield", key: "adm.nav.sos" },
  // Daftar blokir anti fake-order (migrasi 044): label lokal id/en.
  { href: "/admin/blocklist", icon: "shield", label: { id: "Daftar Blokir", en: "Blocklist" } },
  // Pengumuman notifikasi customer Promo/Info (migrasi 053).
  { href: "/admin/notifications", icon: "bell", label: { id: "Notifikasi", en: "Notifications" } },
];

const PORTAL = [
  { href: "https://driver.tinulung.web.id/", key: "adm.ov.portalLanding" },
  { href: "https://driver.tinulung.web.id/daftar", key: "adm.ov.portalSignup" },
  { href: "https://driver.tinulung.web.id/dokumen", key: "adm.ov.portalDocs" },
];

export default function AdminShell({ children }) {
  return (
    <AdminPinGate>
      {(pin, logout) => <ShellBody pin={pin} logout={logout}>{children}</ShellBody>}
    </AdminPinGate>
  );
}

function ShellBody({ pin, logout, children }) {
  const pathname = usePathname();
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [sideOpen, setSideOpen] = useState(false);
  const [showLang, setShowLang] = useState(false);

  const isActive = (href) =>
    href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="adm-layout">
      {sideOpen && <div className="adm-backdrop" onClick={() => setSideOpen(false)} aria-hidden="true" />}
      <aside className={`adm-sidebar${sideOpen ? " open" : ""}`} aria-label={t("adm.nav.summary")}>
        <button type="button" className="adm-side-close" onClick={() => setSideOpen(false)} aria-label={t("adm.common.close")}>✕</button>
        <div className="adm-brand"><span className="adm-brand-mark">T</span><span className="adm-brand-text">Tinulung<span>Admin Panel</span></span></div>
        <nav className="adm-nav" aria-label={t("adm.nav.summary")}>
          <div className="adm-nav-label">{t("adm.nav.menuLabel")}</div>
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className={isActive(item.href) ? "active" : ""} onClick={() => setSideOpen(false)}>
              <ServiceIcon name={item.icon} size={20} />{item.label ? (item.label[lang] || item.label.id) : t(item.key)}
            </Link>
          ))}
        </nav>
        <div className="adm-nav-label">{t("adm.ov.portalTitle")}</div>
        <nav className="adm-nav adm-nav-sub" aria-label={t("adm.ov.portalTitle")}>
          {PORTAL.map((item) => (
            <Link key={item.href} href={item.href} onClick={() => setSideOpen(false)}>
              <ServiceIcon name="briefcase" size={20} />{t(item.key)}
            </Link>
          ))}
        </nav>
        <div className="adm-side-foot">
          <Link href="/beranda" onClick={() => setSideOpen(false)}>
            <ServiceIcon name="home" size={20} />{t("adm.nav.backToSite")}
          </Link>
        </div>
      </aside>
      <div className="adm-main">
        <header className="adm-topbar">
          <button type="button" className="adm-menu-btn" onClick={() => setSideOpen(true)} aria-label={t("adm.nav.menu")}>☰</button>
          <strong className="adm-topbar-title">Admin Tinulung</strong>
          <span className="adm-spacer" />
          <button type="button" className="ao-lang" onClick={() => setShowLang(true)} aria-label={t("adm.lang.choose")}>
            <ServiceIcon name="languages" size={18} /> <span className="adm-lang-text">{lang === "en" ? t("adm.lang.en") : t("adm.lang.id")}</span>
          </button>
          <button type="button" className="btn btn-ghost adm-logout" onClick={logout}>
            <span className="adm-logout-full">{t("adm.gate.logout")}</span>
            <span className="adm-logout-short">{t("adm.gate.logoutShort")}</span>
          </button>
          <span className="adm-avatar" title="Admin">A</span>
        </header>
        <LanguageSheet open={showLang} onClose={() => setShowLang(false)} />
        <main className="adm-content">{typeof children === "function" ? children(pin) : children}</main>
      </div>
    </div>
  );
}
