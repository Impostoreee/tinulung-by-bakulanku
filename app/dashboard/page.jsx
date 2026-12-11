"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { SERVICES, totalFare, rupiah, APP_FEE, REGIONS } from "../lib/fares";
import { getSession, getBalance } from "../lib/dashboard";
import DashboardOrderForm from "../components/DashboardOrderForm";
import { useLanguage } from "../components/LanguageProvider";
import ServiceIcon from "../components/ServiceIcon";

// Ikon SVG per layanan (bukan emoji).
const SERVICE_ICON = {
  motor: "motor",
  hemat: "car",
  xl: "car",
  dmotor: "box",
  dmobil: "box",
  tfood: "food",
};

// Beranda dashboard pelanggan: kartu Saldo Bakulanku × Tinulung, tombol
// Top Up dan Pesan Sekarang, lima layanan berstatus Tersedia (T-Food Segera),
// dan peta wilayah Karesidenan Madiun (6 daerah).
export default function DashboardHome() {
  const router = useRouter();
  const { t } = useLanguage();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(null);
  const [balance, setBalance] = useState(0);

  useEffect(() => {
    const s = getSession();
    if (!s) { router.replace("/dashboard/masuk"); return; }
    setSession(s);
    setBalance(getBalance());
    setReady(true);
  }, [router]);

  if (!ready) return <p>{t("order.dashLoading")}</p>;

  return (
    <>
      <h1>{t("order.dashHello").replace("{name}", session.name)}</h1>
      <p className="lead">{t("order.dashWelcome")}</p>
      {/* Kartu saldo ala GoPay: navy gelap, saldo putih besar, aksi pill. */}
      <div className="wallet-hero">
        <p className="wallet-hero-label">
          <ServiceIcon name="wallet" size={22} /> Saldo Bakulanku
        </p>
        <p className="wallet-balance">{rupiah(balance)}</p>
        <p className="wallet-hero-sub">{t("order.dashWalletSub")}</p>
        <div className="wallet-hero-actions">
          <Link className="btn btn-light" href="/dashboard/dompet">{t("order.dashTopUp")}</Link>
          <Link className="btn btn-outline-light" href="/dashboard/dompet#riwayat">{t("order.dashHistory")}</Link>
        </div>
      </div>
      <h2>{t("order.dashServices")}</h2>
      <div className="svc-list">
        {SERVICES.map((s) => (
          <Link className="svc-row" key={s.id} href={`/dashboard/pesan?service=${s.id}`}>
            <span className="svc-row-icon tint-blue"><ServiceIcon name={SERVICE_ICON[s.id]} size={26} /></span>
            <span className="svc-row-body">
              <span className="svc-row-name">{s.name}</span>
              <span className="svc-row-variant">{t(`home.variant.${s.id}`)}</span>
            </span>
            <span className="svc-row-price">{s.comingSoon ? t("home.soon") : <>{t("order.dashFrom").replace("{amount}", rupiah(totalFare(s, 5) + APP_FEE))}<small>{t("order.dashFromDistance")}</small></>}</span>
            <span className="svc-row-chev"><ServiceIcon name="chevron" size={22} /></span>
          </Link>
        ))}
      </div>
      <h2>{t("order.dashQuick")}</h2>
      <DashboardOrderForm />
      <h2>{t("order.dashRegionTitle")}</h2>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
        {REGIONS.map((r) => (
          <div className="card" key={r.name}><strong>{r.name}</strong><p style={{ fontSize: "0.9rem" }}>{r.desc}</p></div>
        ))}
      </div>
      {/* Informasi (Kelompok F, 11 Des 2026): topbar/drawer web lama
          tidak lagi tampil di rute dalam aplikasi, jadi jalan ke
          halaman info publik disediakan sebagai baris daftar pola
          referensi di sini (Tarif/Wilayah/Bantuan juga ada di
          Beranda -> Lainnya; FAQ/Ketentuan/Privasi juga di Profil). */}
      <h2>{t("common.nav.info")}</h2>
      <div className="ui-card dash-info-card">
        <div className="ui-list">
          {[
            { href: "/layanan", label: "common.nav.services", icon: "grid", tone: "blue" },
            { href: "/kalkulator-tarif", label: "common.nav.fareCalculator", icon: "receipt", tone: "sky" },
            { href: "/wilayah-layanan", label: "common.nav.serviceArea", icon: "pin", tone: "teal" },
            { href: "/cara-pesan", label: "common.nav.howToOrder", icon: "check", tone: "violet" },
            { href: "/tanya-jawab", label: "common.nav.faq", icon: "help", tone: "yellow" },
          ].map((r) => (
            <Link className="ui-row" key={r.href} href={r.href}>
              <span className={`ui-tile ui-tile--${r.tone}`} aria-hidden="true">
                <ServiceIcon name={r.icon} size={22} />
              </span>
              <span className="ui-row-main">
                <span className="ui-row-title">{t(r.label)}</span>
              </span>
              <span className="ui-row-chevron" aria-hidden="true">
                <ServiceIcon name="chevron" size={20} />
              </span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
