"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import AdminPinGate from "../components/AdminPinGate";
import { apiFetch } from "../lib/tinulung-api";

// Overview admin: order live, driver pending, SOS terbuka.
// API tidak punya GET /admin/overview — angka dihitung dari tiga list:
// GET /admin/orders (pagination.total), GET /admin/drivers?status=PENDING,
// GET /admin/sos (default OPEN).
export default function AdminOverview() {
  return (
    <AdminPinGate>
      {(pin) => <OverviewBody pin={pin} />}
    </AdminPinGate>
  );
}

function OverviewBody({ pin }) {
  const [counts, setCounts] = useState({ live: null, pending: null, sos: null });
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch("/admin/orders", { pin }),
      apiFetch("/admin/drivers?status=PENDING", { pin }),
      apiFetch("/admin/sos", { pin }),
    ]).then(([o, d, s]) => {
      if (cancelled) return;
      setLoading(false);
      if (o.ok || d.ok || s.ok) {
        setApiDown(false);
        setCounts({
          live: o.ok ? o.data?.pagination?.total ?? (Array.isArray(o.data?.orders) ? o.data.orders.length : null) : null,
          pending: d.ok ? d.data?.pagination?.total ?? (Array.isArray(d.data?.drivers) ? d.data.drivers.length : null) : null,
          sos: s.ok ? s.data?.pagination?.total ?? (Array.isArray(s.data?.sos_alerts) ? s.data.sos_alerts.length : null) : null,
        });
      } else setApiDown(true);
    });
    return () => { cancelled = true; };
  }, [pin]);

  return (
    <>
      <h1>Admin Tinulung</h1>
      <p className="lead">Ringkasan operasional hari ini.</p>
      {loading && <p>Memuat ringkasan…</p>}
      {apiDown && <p className="sheet-hint">Ringkasan belum bisa dimuat — layanan admin belum aktif.</p>}
      <div className="grid grid-3">
        <Link href="/admin/orders" className="card" style={{ textDecoration: "none" }}>
          <h3>Order live</h3>
          <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0" }}>{counts.live ?? "—"}</p>
          <p>Order yang sedang berjalan. Lihat detail →</p>
        </Link>
        <Link href="/admin/drivers" className="card" style={{ textDecoration: "none" }}>
          <h3>Driver menunggu verifikasi</h3>
          <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0" }}>{counts.pending ?? "—"}</p>
          <p>Dokumen driver yang perlu diperiksa. Periksa →</p>
        </Link>
        <Link href="/admin/sos" className="card" style={{ textDecoration: "none" }}>
          <h3>SOS terbuka</h3>
          <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0", color: counts.sos ? "#c0392b" : "inherit" }}>{counts.sos ?? "—"}</p>
          <p>Sinyal darurat yang belum ditangani. Tangani →</p>
        </Link>
      </div>
      <div className="grid grid-2" style={{ marginTop: "1rem" }}>
        <Link href="/admin/tariff" className="card" style={{ textDecoration: "none" }}>
          <h3>Tarif layanan</h3>
          <p>Ubah dasar / per-km / minimum per layanan. Surge selalu 1.00 (nonaktif).</p>
        </Link>
        <div className="card">
          <h3>Portal driver</h3>
          <p><Link href="/driver">Landing driver</Link> · <Link href="/driver/daftar">Pendaftaran</Link> · <Link href="/driver/dokumen">Dokumen</Link></p>
        </div>
      </div>
    </>
  );
}
