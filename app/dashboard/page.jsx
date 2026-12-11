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
    </>
  );
}
