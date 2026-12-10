"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import AdminShell from "../components/AdminShell";
import ServiceIcon from "../components/ServiceIcon";
import { RevenueAreaChart, OrdersBarChart } from "../components/AdminCharts";
import { useLanguage } from "../components/LanguageProvider";
import { apiFetch } from "../lib/tinulung-api";
import { rupiah } from "../lib/fares";
import { tAdmin } from "../lib/i18n/admin";

// Overview admin: angka dihitung DI SERVER (GET /admin/overview).
// Bila endpoint itu belum tersedia (API lama), fallback ke perhitungan
// dari tiga list (orders/drivers/sos) untuk tiga kartu lama, dan kartu
// baru menampilkan "—" + catatan jujur.
// Tampilan lega ala Monitoring Bakulanku (11 Des 2026): judul ringkas
// (bukan lagi "Admin Tinulung" besar + lead), KPI berikon tanpa
// deskripsi panjang, grafik area pendapatan + bar order 7 hari
// (data ASLI dari ov.daily — hari kosong = 0, total 0 = pesan jujur).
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
  const locale = lang === "en" ? "en-US" : "id-ID";
  const daily = ov?.daily || [];
  const revenue7 = daily.reduce((a, p) => a + (p.revenue || 0), 0);
  const orders7 = daily.reduce((a, p) => a + (p.orders || 0), 0);

  return (
    <>
      <div className="adm-page-head">
        <p className="adm-page-pretitle">Admin Tinulung</p>
        <h1>{t("adm.nav.summary")}</h1>
        <p className="adm-page-sub">
          {ov && ov.generated_at
            ? `${t("adm.ov.updated")} ${new Date(ov.generated_at).toLocaleString(locale)} (WIB)`
            : t("adm.ov.lead")}
        </p>
      </div>
      {loading && <p>{t("adm.ov.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.ov.apiDown")}</p>}
      <div className="adm-kpis">
        <Link href="/admin/orders" className="adm-kpi">
          <span className="adm-kpi-ico t1"><ServiceIcon name="receipt" size={22} /></span>
          <small>{t("adm.ov.liveTitle")}</small>
          <strong>{live ?? "—"}</strong>
          <p>{t("adm.ov.liveShort")}</p>
        </Link>
        <Link href="/admin/drivers" className="adm-kpi">
          <span className="adm-kpi-ico t3"><ServiceIcon name="users" size={22} /></span>
          <small>{t("adm.ov.pendingTitle")}</small>
          <strong>{pending ?? "—"}</strong>
          <p>{t("adm.ov.pendingShort")}</p>
        </Link>
        <Link href="/admin/sos" className={`adm-kpi${sos ? " adm-kpi--danger" : ""}`}>
          <span className="adm-kpi-ico t4"><ServiceIcon name="shield" size={22} /></span>
          <small>{t("adm.ov.sosTitle")}</small>
          <strong>{sos ?? "—"}</strong>
          <p>{t("adm.ov.sosShort")}</p>
        </Link>
        <div className="adm-kpi">
          <span className="adm-kpi-ico t2"><ServiceIcon name="clock" size={22} /></span>
          <small>{t("adm.ov.todayTitle")}</small>
          <strong>{ov ? ov.orders_today?.total ?? "—" : "—"}</strong>
          <p>
            {t("adm.ov.today.completed")} {ov ? ov.orders_today?.completed ?? "—" : "—"} · {t("adm.ov.today.cancelled")} {ov ? ov.orders_today?.cancelled ?? "—" : "—"}
          </p>
        </div>
      </div>
      {ov && (
        <div className="adm-grid-2">
          <div className="adm-panel">
            <div className="adm-panel-head">
              <h3>{t("adm.ov.chartRevenueTitle")}</h3>
              <span className="adm-chip">{t("adm.ov.chart7days")}</span>
            </div>
            <p className="adm-big">{rupiah(revenue7)}</p>
            <RevenueAreaChart daily={daily} locale={locale} emptyLabel={t("adm.ov.chartEmpty")} tooltipSuffix={t("adm.ov.chartOrdersSuffix")} />
          </div>
          <div className="adm-panel">
            <div className="adm-panel-head">
              <h3>{t("adm.ov.chartOrdersTitle")}</h3>
              <span className="adm-chip">{t("adm.ov.chart7days")}</span>
            </div>
            <p className="adm-big">{orders7} <small style={{ fontSize: "1rem", fontWeight: 600, color: "var(--muted)" }}>{t("adm.ov.chartOrdersSuffix")}</small></p>
            <OrdersBarChart daily={daily} locale={locale} emptyLabel={t("adm.ov.chartEmpty")} />
          </div>
        </div>
      )}
      {ov && (
        <div className="adm-grid-3">
          <div className="adm-panel">
            <h3>{t("adm.ov.driversTitle")}</h3>
            <p className="adm-big">{ov.drivers?.online ?? "—"} {t("adm.ov.drivers.online")}</p>
            <p>
              {t("adm.ov.drivers.total")} {ov.drivers?.total ?? "—"} · {t("adm.ov.drivers.approved")} {ov.drivers?.approved ?? "—"} ·
              {t("adm.ov.drivers.suspended")} {ov.drivers?.suspended ?? "—"} · {t("adm.ov.drivers.docsPending")} {ov.drivers?.docs_pending_review ?? "—"}
            </p>
          </div>
          <div className="adm-panel">
            <h3>{t("adm.ov.revenueTitle")}</h3>
            <p className="adm-big">{ov.platform ? rupiah(ov.platform.revenue_today ?? 0) : "—"}</p>
            <p>{t("adm.ov.revenue.totalAll")} {ov.platform ? rupiah(ov.platform.revenue_total ?? 0) : "—"} · {t("adm.ov.revenue.customers")} {ov.customers?.total ?? "—"} ({ov.customers?.today ?? "—"} {t("adm.ov.revenue.newToday")})</p>
          </div>
          <div className="adm-panel">
            <h3>{t("adm.ov.walletsTotal")}</h3>
            <p className="adm-big">{rupiah(ov.wallets_total_balance ?? 0)}</p>
            <p>{t("adm.ov.computedAt")} {ov.generated_at ? new Date(ov.generated_at).toLocaleString(locale) : ""} (WIB).</p>
          </div>
        </div>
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
