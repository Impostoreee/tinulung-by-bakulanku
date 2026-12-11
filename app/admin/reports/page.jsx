"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — laporan / ekspor rekap (Andrea 11 Des 2026).
// Ringkasan order + pendapatan per rentang tanggal (WIB, maks 90
// hari), tabel harian, dan tombol unduh CSV. Biaya jasa aplikasi
// tidak tampil sebagai angka karena tidak terpisah dari komisi
// di ledger — ada catatan jujur di bawah ringkasan.
// API:
//   GET /admin/reports/summary?from=&to=
//   GET /admin/reports/export?from=&to= (CSV, tautan biasa — sesi
//        admin via cookie httpOnly)
function todayWib() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function daysAgoWib(n) {
  return new Date(Date.now() + 7 * 3600 * 1000 - n * 86400000)
    .toISOString()
    .slice(0, 10);
}

export default function AdminReports() {
  return (
    <AdminShell>
      {(pin) => <ReportsBody pin={pin} />}
    </AdminShell>
  );
}

function rupiah(n) {
  return `Rp${(Number(n) || 0).toLocaleString("id-ID")}`;
}

function ReportsBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [from, setFrom] = useState(() => daysAgoWib(29));
  const [to, setTo] = useState(() => todayWib());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setMsg("");
    const r = await apiFetch(
      `/admin/reports/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      { pin },
    );
    setLoading(false);
    if (r.ok) {
      setData(r.data);
      setApiDown(false);
    } else {
      setApiDown(true);
      setMsg(
        r.error === "unavailable"
          ? t("adm.common.unavailable")
          : String(r.error || ""),
      );
    }
  }, [pin, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const totals = data?.totals;
  const daily = Array.isArray(data?.daily) ? data.daily : [];
  const exportHref = `/api/tinulung/admin/reports/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

  return (
    <div>
      <div className="adm-page-head">
        <h1>{t("adm.rep.title")}</h1>
      </div>
      <p className="lead">{t("adm.rep.lead")}</p>
      {apiDown && <p className="sheet-hint">{t("adm.rep.apiDown")}</p>}
      {msg && <p className="sheet-hint">{msg}</p>}
      <div
        style={{
          display: "flex",
          gap: "0.75rem",
          flexWrap: "wrap",
          alignItems: "end",
          marginBottom: "1rem",
        }}
      >
        <div className="field" style={{ maxWidth: 200, marginBottom: 0 }}>
          <label>{t("adm.rep.from")}</label>
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="field" style={{ maxWidth: 200, marginBottom: 0 }}>
          <label>{t("adm.rep.to")}</label>
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <a className="btn" href={exportHref} download>
          {t("adm.rep.downloadCsv")}
        </a>
      </div>
      {loading ? (
        <p className="lead">{t("adm.ov.loading")}</p>
      ) : totals ? (
        <>
          <div className="adm-kpis">
            <div className="adm-kpi">
              <small>{t("adm.rep.orders")}</small>
              <strong>{totals.orders}</strong>
              <p>
                {t("adm.rep.completed")}: {totals.completed} ·{" "}
                {t("adm.rep.cancelled")}: {totals.cancelled}
              </p>
            </div>
            <div className="adm-kpi">
              <small>{t("adm.rep.revenue")}</small>
              <strong>{rupiah(totals.revenue_platform)}</strong>
              <p>{t("adm.rep.revenueNote")}</p>
            </div>
            <div className="adm-kpi">
              <small>{t("adm.rep.driverShare")}</small>
              <strong>{rupiah(totals.driver_share)}</strong>
              <p>{t("adm.rep.driverShareNote")}</p>
            </div>
          </div>
          <p className="sheet-hint">{t("adm.rep.appFeeNote")}</p>
          {daily.length === 0 ? (
            <p className="lead">{t("adm.rep.empty")}</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t("adm.rep.date")}</th>
                  <th>{t("adm.rep.orders")}</th>
                  <th>{t("adm.rep.completed")}</th>
                  <th>{t("adm.rep.cancelled")}</th>
                  <th>{t("adm.rep.revenue")}</th>
                </tr>
              </thead>
              <tbody>
                {daily.map((d) => (
                  <tr key={d.date}>
                    <td>{d.date}</td>
                    <td>{d.orders}</td>
                    <td>{d.completed}</td>
                    <td>{d.cancelled}</td>
                    <td>{rupiah(d.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : null}
    </div>
  );
}
