"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { SERVICES, totalFare, rupiah, REGIONS } from "../lib/fares";
import { getSession, getBalance } from "../lib/dashboard";
import DashboardOrderForm from "../components/DashboardOrderForm";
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

  if (!ready) return <p>Memuat dashboard…</p>;

  return (
    <>
      <h1>Halo, {session.name}</h1>
      <p className="lead">Selamat datang di dashboard pelanggan Tinulung.</p>
      {/* Kartu saldo ala GoPay: navy gelap, saldo putih besar, aksi pill. */}
      <div className="wallet-hero">
        <div className="wallet-hero-head">
          <img src="/dompet-bakulanku-tinulung.png" alt="Dompet Bakulanku × Tinulung" className="wallet-logo" />
          <div>
            <h2 className="wallet-hero-title">Saldo Bakulanku × Tinulung</h2>
            <p className="wallet-hero-sub">Satu dompet untuk toko Bakulanku dan Tinulung.</p>
          </div>
        </div>
        <p className="wallet-balance">{rupiah(balance)}</p>
        <div className="wallet-hero-actions">
          <Link className="btn btn-light" href="/dashboard/dompet">Top Up</Link>
          <Link className="btn btn-outline-light" href="/dashboard/pesan">Pesan Sekarang</Link>
        </div>
      </div>
      <h2>Layanan tersedia</h2>
      <div className="svc-list">
        {SERVICES.map((s) => (
          <Link className="svc-row" key={s.id} href="/dashboard/pesan">
            <span className="svc-row-icon tint-blue"><ServiceIcon name={SERVICE_ICON[s.id]} size={26} /></span>
            <span className="svc-row-body">
              <span className="svc-row-name">{s.name}</span>
              <span className="svc-row-variant">{s.variant}</span>
            </span>
            <span className="svc-row-price">{s.comingSoon ? "Segera" : <>mulai {rupiah(totalFare(s, 5))}<small>jarak 5 km</small></>}</span>
            <span className="svc-row-chev"><ServiceIcon name="chevron" size={22} /></span>
          </Link>
        ))}
      </div>
      <h2>Pesan cepat</h2>
      <DashboardOrderForm />
      <h2>Wilayah layanan</h2>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
        {REGIONS.map((r) => (
          <div className="card" key={r.name}><strong>{r.name}</strong><p style={{ fontSize: "0.9rem" }}>{r.desc}</p></div>
        ))}
      </div>
    </>
  );
}
