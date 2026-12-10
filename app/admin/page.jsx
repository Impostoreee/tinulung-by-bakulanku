"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import AdminPinGate from "../components/AdminPinGate";
import { apiFetch } from "../lib/tinulung-api";
import { rupiah } from "../lib/fares";

// Overview admin: angka dihitung DI SERVER (GET /admin/overview).
// Bila endpoint itu belum tersedia (API lama), fallback ke perhitungan
// dari tiga list (orders/drivers/sos) untuk tiga kartu lama, dan kartu
// baru menampilkan "—" + catatan jujur.
export default function AdminOverview() {
  return (
    <AdminPinGate>
      {(pin) => <OverviewBody pin={pin} />}
    </AdminPinGate>
  );
}

function OverviewBody({ pin }) {
  const [ov, setOv] = useState(null);
  const [counts, setCounts] = useState({ live: null, pending: null, sos: null });
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/admin/overview", { pin }).then((r) => {
      if (cancelled) return;
      if (r.ok) {
        setOv(r.data || null);
        setLoading(false);
        setApiDown(false);
        return;
      }
      // Fallback: tiga list lama.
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
    });
    return () => { cancelled = true; };
  }, [pin]);

  const live = ov ? ov.orders_active : counts.live;
  const pending = ov ? ov.drivers?.pending_verification : counts.pending;
  const sos = ov ? ov.sos_open : counts.sos;

  return (
    <>
      <h1>Admin Tinulung</h1>
      <p className="lead">Ringkasan operasional hari ini.</p>
      {loading && <p>Memuat ringkasan…</p>}
      {apiDown && <p className="sheet-hint">Ringkasan belum bisa dimuat — layanan admin belum aktif.</p>}
      <div className="grid grid-3">
        <Link href="/admin/orders" className="card" style={{ textDecoration: "none" }}>
          <h3>Order live</h3>
          <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0" }}>{live ?? "—"}</p>
          <p>Order yang sedang berjalan. Lihat detail →</p>
        </Link>
        <Link href="/admin/drivers" className="card" style={{ textDecoration: "none" }}>
          <h3>Driver menunggu verifikasi</h3>
          <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0" }}>{pending ?? "—"}</p>
          <p>Dokumen driver yang perlu diperiksa. Periksa →</p>
        </Link>
        <Link href="/admin/sos" className="card" style={{ textDecoration: "none" }}>
          <h3>SOS terbuka</h3>
          <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0", color: sos ? "#c0392b" : "inherit" }}>{sos ?? "—"}</p>
          <p>Sinyal darurat yang belum ditangani. Tangani →</p>
        </Link>
      </div>
      {ov && (
        <>
          <div className="grid grid-3" style={{ marginTop: "1rem" }}>
            <div className="card">
              <h3>Order hari ini</h3>
              <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0" }}>{ov.orders_today?.total ?? "—"}</p>
              <p>
                Selesai {ov.orders_today?.completed ?? "—"} · Batal {ov.orders_today?.cancelled ?? "—"} ·
                Mencari {ov.orders_today?.by_status?.SEARCHING ?? "—"} · Dijalankan {((ov.orders_today?.by_status?.ASSIGNED ?? 0) + (ov.orders_today?.by_status?.ARRIVED ?? 0) + (ov.orders_today?.by_status?.IN_TRIP ?? 0))}
              </p>
            </div>
            <div className="card">
              <h3>Driver</h3>
              <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0" }}>{ov.drivers?.online ?? "—"} online</p>
              <p>
                Total {ov.drivers?.total ?? "—"} · Disetujui {ov.drivers?.approved ?? "—"} ·
                Ditangguhkan {ov.drivers?.suspended ?? "—"} · Dokumen menunggu review {ov.drivers?.docs_pending_review ?? "—"}
              </p>
            </div>
            <div className="card">
              <h3>Pendapatan platform hari ini</h3>
              <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0" }}>{ov.platform ? rupiah(ov.platform.revenue_today ?? 0) : "—"}</p>
              <p>Total keseluruhan: {ov.platform ? rupiah(ov.platform.revenue_total ?? 0) : "—"} · Pelanggan: {ov.customers?.total ?? "—"} ({ov.customers?.today ?? "—"} baru hari ini)</p>
            </div>
          </div>
          <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>Total saldo semua dompet pelanggan: {rupiah(ov.wallets_total_balance ?? 0)} · Dihitung server {ov.generated_at ? new Date(ov.generated_at).toLocaleString("id-ID") : ""} (WIB).</p>
        </>
      )}
      {!ov && !loading && !apiDown && (
        <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>Ringkasan lengkap (order hari ini, driver online, pendapatan platform) belum tersedia — endpoint overview server belum aktif; angka di atas dihitung dari daftar.</p>
      )}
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
