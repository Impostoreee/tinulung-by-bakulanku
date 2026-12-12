"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import AdminShell from "../components/AdminShell";
import ServiceIcon from "../components/ServiceIcon";
import { RevenueAreaChart, OrdersBarChart, DonutChart, Sparkline } from "../components/AdminCharts";
import { useLanguage } from "../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../lib/tinulung-api";
import { rupiah } from "../lib/services-public";
import { tAdmin } from "../lib/i18n/admin";

// Overview admin: angka dihitung DI SERVER (GET /admin/overview).
// Bila endpoint itu belum tersedia (API lama), fallback ke perhitungan
// dari tiga list (orders/drivers/sos) untuk tiga ubin lama, dan ubin
// baru menampilkan "—" + catatan jujur.
// Tampilan ala Modernize (AdminMart, Andrea 11 Des 2026): ubin
// statistik pastel 3 kolom, kartu "Revenue Updates" (grafik + ringkasan
// + tombol laporan), donut status order hari ini, sparkline pendapatan
// hari ini dengan tren vs kemarin, dan bar order 7 hari (batang tertinggi
// biru, sisanya abu muda). Semua grafik memakai DATA ASLI dari ov.daily
// — hari kosong = 0, total 0 = pesan jujur. Logika data tidak berubah,
// hanya bungkus tampilannya.
export default function AdminOverview() {
  return (
    <AdminShell>
      {(pin) => <OverviewBody pin={pin} />}
    </AdminShell>
  );
}

// Rupiah ringkas untuk ubin (muat di ubin 3 kolom di HP).
function rpCompact(n) {
  if (n == null) return "—";
  if (n >= 1e9) return `Rp${(n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 1 })} M`;
  if (n >= 1e6) return `Rp${(n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  if (n >= 1e3) return `Rp${Math.round(n / 1e3)} rb`;
  return rupiah(n);
}

function OverviewBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [ov, setOv] = useState(null);
  const [counts, setCounts] = useState({ live: null, pending: null, sos: null });
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  // Periode grafik + angka N-hari: 7 atau 30 hari (Temuan 5, 11 Des 2026).
  const [days, setDays] = useState(7);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch(`/admin/overview?days=${days}`, { pin }).then((r) => {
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
  }, [pin, days]);

  const live = ov ? ov.orders_active : counts.live;
  const pending = ov ? ov.drivers?.pending_verification : counts.pending;
  const sos = ov ? ov.sos_open : counts.sos;
  const locale = lang === "en" ? "en-US" : "id-ID";
  const daily = ov?.daily || [];
  const revenue7 = daily.reduce((a, p) => a + (p.revenue || 0), 0);
  const orders7 = daily.reduce((a, p) => a + (p.orders || 0), 0);
  const revToday = ov?.platform?.revenue_today ?? null;
  const revYesterday = daily.length >= 2 ? daily[daily.length - 2].revenue : null;
  const todayTotal = ov?.orders_today?.total ?? null;

  // Tren pendapatan hari ini vs kemarin (jujur: tanpa data kemarin,
  // tampil "baru" bila hari ini > 0, atau "—" bila keduanya 0).
  let trend = null;
  if (revToday != null && revYesterday != null) {
    if (revYesterday > 0) {
      const pct = ((revToday - revYesterday) / revYesterday) * 100;
      trend = { up: pct >= 0, text: `${pct >= 0 ? "+" : ""}${Math.round(pct)}% ${t("adm.ov.vsYesterday")}` };
    } else if (revToday > 0) trend = { up: true, text: t("adm.ov.trendNew") };
    // Keduanya 0: "—" saja membingungkan — beri penjelasan singkat.
    else trend = { up: null, text: "—", note: t("adm.ov.trendNoData") };
  }

  const donutSegments = ov ? [
    { label: t("adm.ov.today.completed"), value: ov.orders_today?.completed ?? 0, color: "#5D87FF" },
    { label: t("adm.ov.today.running"), value: ov.orders_today?.running ?? 0, color: "#49BEFF" },
    { label: t("adm.ov.today.searching"), value: ov.orders_today?.searching ?? 0, color: "#B7C9F5" },
    { label: t("adm.ov.today.cancelled"), value: ov.orders_today?.cancelled ?? 0, color: "#E5EAF6" },
  ] : [];

  const tiles = [
    { href: "/admin/orders", tone: "blue", icon: "receipt", label: t("adm.ov.liveTitle"), value: live ?? "—" },
    { href: "/admin/drivers", tone: "orange", icon: "users", label: t("adm.drv.filter.pending"), value: pending ?? "—" },
    { href: "/admin/sos", tone: "red", icon: "shield", label: t("adm.ov.sosTitle"), value: sos ?? "—", danger: !!sos },
    { href: "/admin/orders", tone: "teal", icon: "clock", label: t("adm.ov.todayTitle"), value: todayTotal ?? "—" },
    { href: "/admin/drivers", tone: "green", icon: "users", label: t("adm.ov.onlineTitle"), value: ov ? (ov.drivers?.online ?? "—") : "—" },
    { href: "/admin/reports", tone: "purple", icon: "wallet", label: t("adm.ov.todayRevenue"), value: revToday != null ? rpCompact(revToday) : "—" },
  ];

  return (
    <>
      <div className="adm-page-head">
        <h1>{t("adm.nav.summary")}</h1>
        <p className="adm-page-sub">
          {ov && ov.generated_at
            ? `${t("adm.ov.updated")} ${formatDateTime(ov.generated_at, lang)} (WIB)`
            : t("adm.ov.lead")}
        </p>
        <div className="field" style={{ maxWidth: 180, marginTop: 8, marginBottom: 0 }}>
          <label>{t("adm.ov.periodLabel")}</label>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>{t("adm.ov.chartNDays").replace("{days}", "7")}</option>
            <option value={30}>{t("adm.ov.chartNDays").replace("{days}", "30")}</option>
          </select>
        </div>
      </div>
      {loading && <p>{t("adm.ov.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.ov.apiDown")}</p>}

      <div className="adm-tiles">
        {tiles.map((tile) => {
          const inner = (
            <>
              <span className="adm-tile-ico"><ServiceIcon name={tile.icon} size={34} /></span>
              <span className="adm-tile-label">{tile.label}</span>
              <strong className="adm-tile-value">{tile.value}</strong>
            </>
          );
          const cls = `adm-tile adm-tile--${tile.tone}${tile.danger ? " adm-tile--danger" : ""}`;
          return tile.href
            ? <Link key={tile.label} href={tile.href} className={cls}>{inner}</Link>
            : <div key={tile.label} className={cls}>{inner}</div>;
        })}
      </div>

      {ov && (
        <div className="adm-panel adm-rev">
          <div className="adm-panel-head">
            <div>
              <h3>{t("adm.ov.revTitle")}</h3>
              <p className="adm-panel-sub">{t("adm.ov.revSub")}</p>
            </div>
            <span className="adm-chip">{t("adm.ov.chartNDays").replace("{days}", String(days))}</span>
          </div>
          <div className="adm-rev-body">
            <div className="adm-rev-chart">
              <RevenueAreaChart daily={daily} locale={locale} emptyLabel={t("adm.ov.chartEmptyRevenue")} tooltipSuffix={t("adm.ov.chartOrdersSuffix")} />
            </div>
            <div className="adm-rev-side">
              <div className="adm-rev-total">
                <span className="adm-rev-total-ico"><ServiceIcon name="grid" size={20} /></span>
                <span>
                  <strong>{rupiah(revenue7)}</strong>
                  <small>{t("adm.ov.revTotal")}</small>
                </span>
              </div>
              <p className="adm-rev-legend">
                <span className="adm-dot" style={{ background: "#5D87FF" }} /> {t("adm.ov.revToday")}
                <strong>{revToday != null ? rupiah(revToday) : "—"}</strong>
              </p>
              <p className="adm-rev-legend">
                <span className="adm-dot" style={{ background: "#49BEFF" }} /> {t("adm.ov.revOrders7").replace("{days}", String(days))}
                <strong>{orders7}</strong>
              </p>
              <Link href="/admin/reports" className="adm-btn-primary">{t("adm.ov.revFull")}</Link>
            </div>
          </div>
        </div>
      )}

      {ov && (
        <div className="adm-grid-2">
          <div className="adm-panel">
            <div className="adm-panel-head">
              <h3>{t("adm.ov.todayTitle")}</h3>
            </div>
            <p className="adm-big">{todayTotal ?? "—"}</p>
            {todayTotal > 0 ? (
              <>
                <DonutChart segments={donutSegments} />
                <div className="adm-donut-legend">
                  {donutSegments.filter((s) => s.value > 0).map((s) => (
                    <span key={s.label}><span className="adm-dot" style={{ background: s.color }} /> {s.label} <strong>{s.value}</strong></span>
                  ))}
                </div>
              </>
            ) : (
              <p className="adm-empty">{t("adm.ov.chartEmptyToday")}</p>
            )}
          </div>
          <div className="adm-panel adm-spark">
            <div className="adm-panel-head">
              <h3>{t("adm.ov.todayRevenue")}</h3>
              <span className="adm-spark-ico">Rp</span>
            </div>
            <p className="adm-big">{revToday != null ? rupiah(revToday) : "—"}</p>
            {trend && (
              <p className={`adm-trend${trend.up === false ? " adm-trend--down" : ""}`}>
                {trend.up === true ? "↗" : trend.up === false ? "↘" : ""} {trend.text}
                {trend.note ? (
                  <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>{" · "}{trend.note}</span>
                ) : null}
              </p>
            )}
            <Sparkline daily={daily} emptyLabel={t("adm.ov.chartEmptyRevenue")} />
          </div>
        </div>
      )}

      {ov && (
        <div className="adm-panel">
          <div className="adm-panel-head">
            <h3>{t("adm.ov.chartOrdersTitle").replace("{days}", String(days))}</h3>
            <span className="adm-chip">{t("adm.ov.chartNDays").replace("{days}", String(days))}</span>
          </div>
          <p className="adm-big">{orders7} <small style={{ fontSize: "1rem", fontWeight: 600, color: "var(--muted)" }}>{t("adm.ov.chartOrdersSuffix")}</small></p>
          <OrdersBarChart daily={daily} locale={locale} emptyLabel={t("adm.ov.chartEmptyOrders")} />
        </div>
      )}

      {ov && (
        <div className="adm-panel" style={{ marginTop: 18 }}>
          <h3>{t("adm.ov.walletsTotal")}</h3>
          <p className="adm-big">{rupiah(ov.wallets_total_balance ?? 0)}</p>
          <p>{t("adm.ov.revenue.customers")} {ov.customers?.total ?? "—"} ({ov.customers?.today ?? "—"} {t("adm.ov.revenue.newToday")})</p>
        </div>
      )}
      {!ov && !loading && !apiDown && (
        <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{t("adm.ov.fallbackNote")}</p>
      )}
    </>
  );
}
