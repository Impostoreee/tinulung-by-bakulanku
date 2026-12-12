"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker,
  formatRupiah, roleAtLeast, MerchantLoadError, useLoadSeq,
} from "../merchant-shared";

// Laporan penjualan merchant (Batch F Fase 3): MANAGER+ outlet
// terpilih (API reports.view menolak STAFF 403), ringkasan hari
// ini/7 hari/30 hari Asia/Jakarta dari snapshot order selesai:
// sebelum diskon, diskon promo, dibayar, komisi, bersih, Tunai vs
// Saldo, menu terlaris, grafik batang CSS per hari, unduh CSV.

const RANGES = ["today", "7d", "30d"];

function formatDateOnly(dateStr, lang) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(lang === "en" ? "en-GB" : "id-ID", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta",
  });
}
function formatDayShort(dateStr, lang) {
  const d = new Date(`${dateStr}T00:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(lang === "en" ? "en-GB" : "id-ID", {
    day: "numeric", month: "short", timeZone: "Asia/Jakarta",
  });
}

export default function MerchantReports() {
  const { tm, lang } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const canView = m ? roleAtLeast(m, "MANAGER") : false;
  const merchantId = m?.id || null;
  const [range, setRange] = useState("7d");
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const seq = useLoadSeq();

  const load = useCallback(async () => {
    if (!merchantId || !canView) {
      setReport(null);
      return;
    }
    const token = seq.next();
    setLoading(true);
    const r = await apiFetch(
      `/merchants/me/reports?merchant_id=${encodeURIComponent(merchantId)}&range=${range}`,
    );
    if (!seq.isCurrent(token)) return; // rentang/outlet lama, buang
    setLoading(false);
    if (r.ok) {
      setReport(r.data?.report || null);
      setError("");
    } else {
      setReport(null);
      // Label sesuai konteks (bug sisa C), bukan error mentah saja.
      setError(tm("mrc.bugC.reportLoadFailed", { error: r.error || `HTTP ${r.status}` }));
    }
  }, [merchantId, canView, range, seq, tm]);
  useEffect(() => { load(); }, [load]);

  const summary = report?.summary || null;
  const daily = Array.isArray(report?.daily) ? report.daily : [];
  const maxNet = Math.max(0, ...daily.map((d) => Number(d.net_amount) || 0));
  const csvHref = merchantId
    ? `/api/tinulung/merchants/me/reports?merchant_id=${encodeURIComponent(merchantId)}&range=${range}&format=csv`
    : "#";

  function row(label, value, strong = false) {
    return (
      <div className="mrc-report-row" key={label}>
        <span>{label}</span>
        <span style={{ fontWeight: strong ? 800 : 700, color: strong ? "#274BA7" : undefined }}>
          {value}
        </span>
      </div>
    );
  }

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.report.title")} />
      <p className="lead">{tm("mrc.report.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="laporan" />
            {!canView && <p className="mrc-msg mrc-msg-err">{tm("mrc.role.forbidden")}</p>}

            {canView && (
              <>
                <div className="mrc-report-ranges" role="group" aria-label={tm("mrc.report.title")}>
                  {RANGES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={`mrc-report-range${range === r ? " mrc-report-range-on" : ""}`}
                      aria-pressed={range === r}
                      onClick={() => setRange(r)}
                    >
                      {tm(`mrc.report.range.${r}`)}
                    </button>
                  ))}
                  <a className="btn btn-ghost mrc-report-csv" href={csvHref} download>
                    {tm("mrc.report.exportCsv")}
                  </a>
                </div>

                {error && !loading && (
                  <MerchantLoadError tm={tm} text={error} onRetry={load} />
                )}
                {loading && !report && <p>{tm("mrc.common.loading")}</p>}

                {report && summary && (
                  <>
                    <p style={{ color: "#5b6b8c", fontWeight: 600, margin: "0 0 0.75rem" }}>
                      {tm("mrc.report.period", {
                        start: formatDateOnly(report.start_date, lang),
                        end: formatDateOnly(report.end_date, lang),
                      })}
                    </p>
                    {summary.orders === 0 && (
                      <p className="mrc-msg mrc-msg-ok">{tm("mrc.report.empty")}</p>
                    )}
                    <div className="card" style={{ marginBottom: "1rem" }}>
                      {row(tm("mrc.report.orders"), String(summary.orders))}
                      {row(tm("mrc.report.beforeDiscount"), formatRupiah(summary.food_total_before_discount))}
                      {row(tm("mrc.report.discount"), `−${formatRupiah(summary.discount_amount)}`)}
                      {row(tm("mrc.report.paid"), formatRupiah(summary.food_total))}
                      {row(tm("mrc.report.commission"), `−${formatRupiah(summary.commission_amount)}`)}
                      {row(tm("mrc.report.net"), formatRupiah(summary.net_amount), true)}
                    </div>

                    <div className="card" style={{ marginBottom: "1rem" }}>
                      <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
                        {tm("mrc.report.byPayment")}
                      </h2>
                      {["cash", "balance", "other"]
                        .filter((g) => g !== "other" || report.by_payment?.other?.orders > 0)
                        .map((g) => {
                          const b = report.by_payment?.[g] || { orders: 0, net_amount: 0 };
                          return row(
                            tm(`mrc.report.${g}`),
                            tm("mrc.report.paymentLine", {
                              orders: b.orders,
                              net: formatRupiah(b.net_amount),
                            }),
                          );
                        })}
                    </div>

                    <div className="card" style={{ marginBottom: "1rem" }}>
                      <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.75rem" }}>
                        {tm("mrc.report.daily")}
                      </h2>
                      <div className="mrc-report-chart">
                        {daily.map((d) => (
                          <div key={d.date} className="mrc-report-bar-col">
                            <div
                              className="mrc-report-bar"
                              style={{
                                height: `${maxNet > 0 ? Math.max(2, Math.round(((Number(d.net_amount) || 0) / maxNet) * 100)) : 2}%`,
                              }}
                              title={`${formatDayShort(d.date, lang)} · ${tm("mrc.report.dailyLine", { orders: d.orders, net: formatRupiah(d.net_amount) })}`}
                            />
                            <span className="mrc-report-bar-label">
                              {formatDayShort(d.date, lang)}
                            </span>
                          </div>
                        ))}
                      </div>
                      {daily.map((d) =>
                        row(
                          formatDayShort(d.date, lang),
                          tm("mrc.report.dailyLine", {
                            orders: d.orders,
                            net: formatRupiah(d.net_amount),
                          }),
                        ),
                      )}
                    </div>

                    <div className="card">
                      <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
                        {tm("mrc.report.topItems")}
                      </h2>
                      {(!report.top_items || report.top_items.length === 0) && (
                        <p style={{ margin: 0, color: "#5b6b8c" }}>{tm("mrc.report.topEmpty")}</p>
                      )}
                      {(report.top_items || []).map((item, i) =>
                        row(
                          `${i + 1}. ${item.nama}`,
                          tm("mrc.report.topLine", {
                            qty: item.qty,
                            subtotal: formatRupiah(item.subtotal),
                          }),
                        ),
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
