"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { SERVICES, totalFare, rupiah, REGIONS } from "../lib/fares";
import { getSession, getBalance } from "../lib/dashboard";
import DashboardOrderForm from "../components/DashboardOrderForm";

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
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
        <div className="card">
          <div className="wallet-head">
            <img src="/dompet-bakulanku-tinulung.png" alt="Dompet Bakulanku × Tinulung" className="wallet-logo" />
            <h3 style={{ margin: 0 }}>Saldo Bakulanku × Tinulung</h3>
          </div>
          <p style={{ fontSize: "1.6rem", fontWeight: 800 }}>{rupiah(balance)}</p>
          <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>Satu dompet untuk toko Bakulanku dan Tinulung.</p>
          <Link className="btn" href="/dashboard/dompet">Top Up</Link>{" "}
          <Link className="btn btn-ghost" href="/dashboard/pesan">Pesan Sekarang</Link>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Layanan tersedia</h3>
          {SERVICES.map((s) => (
            <p key={s.id}>
              <strong>{s.name} · {s.variant}</strong> — {s.comingSoon ? "Segera" : `mulai ${rupiah(totalFare(s, 5))} (5 km)`}
            </p>
          ))}
        </div>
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
