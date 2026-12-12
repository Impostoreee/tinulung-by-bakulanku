"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — laporan / ekspor rekap (Andrea 11 Des 2026).
// Ringkasan order + pendapatan per rentang tanggal (WIB, maks 90
// hari), tabel harian, dan tombol unduh CSV. Tanggal ditampilkan
// DD/MM/YYYY (input teks + parsing) supaya tidak terbaca format
// Amerika. Biaya jasa aplikasi tampil sebagai angka sejak
// pembayaran Saldo mencatatnya sebagai entri ledger terpisah
// (ref_type APP_FEE, Temuan 2, 11 Des 2026). Komisi merchant
// (ref_type MERCHANT_COMMISSION, Batch D) tampil sebagai ubin +
// kolom rincian: sudah termasuk di pendapatan platform, bukan
// tambahan di atasnya.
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

// DD/MM/YYYY -> YYYY-MM-DD (null bila tidak valid / bukan tanggal
// kalender yang benar). Dipakai supaya input tanggal selalu tampil
// format Indonesia di semua browser (input type=date menampilkan
// format lokal browser — di sebagian browser jadi MM/DD/YYYY).
function toDisplay(iso) {
  const [y, m, d] = String(iso).split("-");
  return `${d}/${m}/${y}`;
}

function parseDisplay(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s).trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === iso
    ? iso
    : null;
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
  // Rentang yang dipakai ambil data (ISO, terakhir yang valid);
  // teks input (DD/MM/YYYY) divalidasi dulu sebelum mengubahnya.
  const [range, setRange] = useState(() => ({ from: daysAgoWib(29), to: todayWib() }));
  const [fromText, setFromText] = useState(() => toDisplay(range.from));
  const [toText, setToText] = useState(() => toDisplay(range.to));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async (r) => {
    setLoading(true);
    setMsg("");
    const res = await apiFetch(
      `/admin/reports/summary?from=${encodeURIComponent(r.from)}&to=${encodeURIComponent(r.to)}`,
      { pin },
    );
    setLoading(false);
    if (res.ok) {
      setData(res.data);
      setApiDown(false);
    } else {
      setApiDown(true);
      setMsg(
        res.error === "unavailable"
          ? t("adm.common.unavailable")
          : String(res.error || ""),
      );
    }
  }, [pin]);

  useEffect(() => {
    load(range);
  }, [load, range]);

  // Terapkan tanggal yang diketik setelah berhenti mengetik 400 ms;
  // tanggal tidak valid hanya menampilkan pesan, data lama tetap tampil.
  useEffect(() => {
    const h = setTimeout(() => {
      const f = parseDisplay(fromText);
      const tIso = parseDisplay(toText);
      if (!f || !tIso || f > tIso) {
        setMsg(t("adm.rep.dateInvalid"));
        return;
      }
      setMsg("");
      setRange((prev) => (prev.from === f && prev.to === tIso ? prev : { from: f, to: tIso }));
    }, 400);
    return () => clearTimeout(h);
  }, [fromText, toText]);

  const totals = data?.totals;
  const daily = Array.isArray(data?.daily) ? data.daily : [];
  const exportHref = `/api/tinulung/admin/reports/export?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`;

  // Tanggal baris tabel SELALU DD/MM/YYYY di kedua bahasa — sama
  // seperti input tanggal di atas (yang juga selalu DD/MM/YYYY).
  // Bila tabel mengikuti locale (en: MM/DD/YYYY), string yang sama
  // ('11/12/2026') berarti dua tanggal berbeda di satu halaman.
  // CSV tetap ISO supaya gampang diolah.
  const formatDayDate = (iso) => {
    const [y, m, d] = String(iso).split("-");
    return `${d}/${m}/${y}`;
  };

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
            type="text"
            inputMode="numeric"
            value={fromText}
            onChange={(e) => setFromText(e.target.value)}
            placeholder="DD/MM/YYYY"
          />
        </div>
        <div className="field" style={{ maxWidth: 200, marginBottom: 0 }}>
          <label>{t("adm.rep.to")}</label>
          <input
            type="text"
            inputMode="numeric"
            value={toText}
            onChange={(e) => setToText(e.target.value)}
            placeholder="DD/MM/YYYY"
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
            <div className="adm-kpi">
              <small>{t("adm.rep.appFees")}</small>
              <strong>{rupiah(totals.app_fees)}</strong>
              <p>{t("adm.rep.appFeesNote")}</p>
            </div>
            <div className="adm-kpi">
              <small>{t("adm.rep.merchantCommission")}</small>
              <strong>{rupiah(totals.merchant_commission)}</strong>
              <p>{t("adm.rep.merchantCommissionNote")}</p>
            </div>
          </div>
          {daily.length === 0 ? (
            <p className="lead">{t("adm.rep.empty")}</p>
          ) : (
            <div className="adm-panel" style={{ marginTop: 18 }}>
            <div className="adm-table-wrap">
            <table className="table" style={{ minWidth: 760 }}>
              <thead>
                <tr>
                  <th>{t("adm.rep.date")}</th>
                  <th>{t("adm.rep.orders")}</th>
                  <th>{t("adm.rep.completed")}</th>
                  <th>{t("adm.rep.cancelled")}</th>
                  <th>{t("adm.rep.revenue")}</th>
                  <th>{t("adm.rep.appFees")}</th>
                  <th>{t("adm.rep.driverShare")}</th>
                  <th>{t("adm.rep.merchantCommission")}</th>
                </tr>
              </thead>
              <tbody>
                {daily.map((d) => (
                  <tr key={d.date}>
                    <td>{formatDayDate(d.date)}</td>
                    <td>{d.orders}</td>
                    <td>{d.completed}</td>
                    <td>{d.cancelled}</td>
                    <td>{rupiah(d.revenue)}</td>
                    <td>{rupiah(d.app_fees)}</td>
                    <td>{rupiah(d.driver_share)}</td>
                    <td>{rupiah(d.merchant_commission)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
