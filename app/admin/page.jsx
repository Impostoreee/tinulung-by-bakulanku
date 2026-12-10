"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import AdminShell from "../components/AdminShell";
import { useLanguage } from "../components/LanguageProvider";
import { apiFetch } from "../lib/tinulung-api";
import { rupiah } from "../lib/fares";
import { tAdmin } from "../lib/i18n/admin";

// Overview admin: angka dihitung DI SERVER (GET /admin/overview).
// Bila endpoint itu belum tersedia (API lama), fallback ke perhitungan
// dari tiga list (orders/drivers/sos) untuk tiga kartu lama, dan kartu
// baru menampilkan "—" + catatan jujur.
// Tampilan dashboard ala Monitoring Bakulanku (11 Des 2026):
// AdminShell (sidebar + header) + baris KPI 4 kolom + panel-panel.
// Logika data tidak berubah — hanya bungkus tampilannya.
export default function AdminOverview() {
  return (
    <AdminShell>
      {(pin) => <OverviewBody pin={pin} />}
    </AdminShell>
  );
}

function OverviewBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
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
      <h1>{t("adm.ov.title")}</h1>
      <p className="lead">{t("adm.ov.lead")}</p>
      {loading && <p>{t("adm.ov.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.ov.apiDown")}</p>}
      <div className="adm-kpis">
        <Link href="/admin/orders" className="adm-kpi">
          <small>{t("adm.ov.liveTitle")}</small>
          <strong>{live ?? "—"}</strong>
          <p>{t("adm.ov.liveDesc")}</p>
        </Link>
        <Link href="/admin/drivers" className="adm-kpi">
          <small>{t("adm.ov.pendingTitle")}</small>
          <strong>{pending ?? "—"}</strong>
          <p>{t("adm.ov.pendingDesc")}</p>
        </Link>
        <Link href="/admin/sos" className={`adm-kpi${sos ? " adm-kpi--danger" : ""}`}>
          <small>{t("adm.ov.sosTitle")}</small>
          <strong>{sos ?? "—"}</strong>
          <p>{t("adm.ov.sosDesc")}</p>
        </Link>
        <div className="adm-kpi">
          <small>{t("adm.ov.todayTitle")}</small>
          <strong>{ov ? ov.orders_today?.total ?? "—" : "—"}</strong>
          <p>
            {t("adm.ov.today.completed")} {ov ? ov.orders_today?.completed ?? "—" : "—"} · {t("adm.ov.today.cancelled")} {ov ? ov.orders_today?.cancelled ?? "—" : "—"} ·
            {t("adm.ov.today.searching")} {ov ? ov.orders_today?.by_status?.SEARCHING ?? "—" : "—"} · {t("adm.ov.today.running")} {ov ? ((ov.orders_today?.by_status?.ASSIGNED ?? 0) + (ov.orders_today?.by_status?.ARRIVED ?? 0) + (ov.orders_today?.by_status?.IN_TRIP ?? 0)) : "—"}
          </p>
        </div>
      </div>
      {ov && (
        <>
          <div className="adm-grid-3">
            <div className="adm-panel">
              <h3>{t("adm.ov.driversTitle")}</h3>
              <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0", color: "var(--ink)" }}>{ov.drivers?.online ?? "—"} {t("adm.ov.drivers.online")}</p>
              <p>
                {t("adm.ov.drivers.total")} {ov.drivers?.total ?? "—"} · {t("adm.ov.drivers.approved")} {ov.drivers?.approved ?? "—"} ·
                {t("adm.ov.drivers.suspended")} {ov.drivers?.suspended ?? "—"} · {t("adm.ov.drivers.docsPending")} {ov.drivers?.docs_pending_review ?? "—"}
              </p>
            </div>
            <div className="adm-panel">
              <h3>{t("adm.ov.revenueTitle")}</h3>
              <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0", color: "var(--ink)" }}>{ov.platform ? rupiah(ov.platform.revenue_today ?? 0) : "—"}</p>
              <p>{t("adm.ov.revenue.totalAll")} {ov.platform ? rupiah(ov.platform.revenue_total ?? 0) : "—"} · {t("adm.ov.revenue.customers")} {ov.customers?.total ?? "—"} ({ov.customers?.today ?? "—"} {t("adm.ov.revenue.newToday")})</p>
            </div>
            <div className="adm-panel">
              <h3>{t("adm.ov.walletsTotal")}</h3>
              <p style={{ fontSize: "2rem", fontWeight: 800, margin: "0.25rem 0", color: "var(--ink)" }}>{rupiah(ov.wallets_total_balance ?? 0)}</p>
              <p>{t("adm.ov.computedAt")} {ov.generated_at ? new Date(ov.generated_at).toLocaleString(lang === "en" ? "en-US" : "id-ID") : ""} (WIB).</p>
            </div>
          </div>
        </>
      )}
      {!ov && !loading && !apiDown && (
        <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{t("adm.ov.fallbackNote")}</p>
      )}
      <div className="adm-grid-2">
        <Link href="/admin/tariff" className="adm-panel" style={{ textDecoration: "none", display: "block" }}>
          <h3>{t("adm.ov.tariffTitle")}</h3>
          <p>{t("adm.ov.tariffDesc")}</p>
        </Link>
        <div className="adm-panel">
          <h3>{t("adm.ov.portalTitle")}</h3>
          <p><Link href="/driver">{t("adm.ov.portalLanding")}</Link> · <Link href="/driver/daftar">{t("adm.ov.portalSignup")}</Link> · <Link href="/driver/dokumen">{t("adm.ov.portalDocs")}</Link></p>
        </div>
      </div>
    </>
  );
}
