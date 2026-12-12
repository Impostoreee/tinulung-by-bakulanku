// Admin — pencairan merchant H+1 (Batch E T Merchant, 11 Des 2026).
// Pencairan dibuat per periode (POST generate), transfer bank
// dilakukan admin SECARA MANUAL di luar aplikasi, lalu ditandai
// dibayar di sini; gagal wajib disertai alasan. Nomor rekening
// tampil PENUH di halaman admin ini (untuk transfer), tersamar di
// portal merchant. Merchant siap cair tapi rekeningnya belum
// lengkap tampil sebagai peringatan (missing_bank). Tiap pencairan
// bisa membuka statement order periodenya (lazy load).
// API:
//   GET  /admin/merchant-payouts?status=PENDING|PAID|FAILED|ALL
//   POST /admin/merchant-payouts/generate {}
//   POST /admin/merchant-payouts/[id]/review { action: "PAID"|"FAILED", note }
//   GET  /admin/merchant-payouts/[id]/statement
//   GET  /admin/merchant-payouts/export?status=PENDING (CSV, tautan
//        biasa pola /admin/orders — sesi cookie ikut terkirim)
"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

export default function AdminMerchantPayouts() {
  return (
    <AdminShell>
      {(pin) => <MerchantPayoutsBody pin={pin} />}
    </AdminShell>
  );
}

function rupiah(n) {
  return `Rp${(Number(n) || 0).toLocaleString("id-ID")}`;
}

// Tanggal periode "YYYY-MM-DD" -> tanggal lokal terbaca (tanpa jam,
// tanpa geser zona waktu). Nilai lain diteruskan apa adanya.
function formatDateOnly(value, lang) {
  if (!value) return "—";
  const m = String(value).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(value);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(
    lang === "en" ? "en-US" : "id-ID",
    { day: "numeric", month: "short", year: "numeric" },
  );
}

function MerchantPayoutsBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key, vars) => {
    let s = tAdmin(lang, key);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [payouts, setPayouts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [missingBank, setMissingBank] = useState([]);
  const [periodEnd, setPeriodEnd] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [generating, setGenerating] = useState(false);
  const [note, setNote] = useState({});
  const [stmtOpen, setStmtOpen] = useState({});
  const [stmtByPayout, setStmtByPayout] = useState({});
  const [stmtLoading, setStmtLoading] = useState({});
  const [stmtError, setStmtError] = useState({});

  const statusLabel = (code) => {
    const label = t(`adm.mpay.filter.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code || "—" : label;
  };
  const statusClass = (code) =>
    code === "PAID" ? "doc-approved" : code === "FAILED" ? "doc-rejected" : "doc-pending";
  // Status verifikasi merchant memakai label driver yang sama
  // (PENDING/APPROVED/REJECTED/SUSPENDED), pola merchant-balances.
  const merchantStatusLabel = (code) => {
    const label = t(`adm.drv.filter.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code || "—" : label;
  };
  const merchantStatusClass = (code) =>
    code === "APPROVED"
      ? "doc-approved"
      : code === "REJECTED"
        ? "doc-rejected"
        : code === "SUSPENDED"
          ? "doc-expired"
          : "doc-pending";
  const paymentLabel = (method) => {
    const v = String(method || "").trim().toLowerCase();
    if (v === "tunai" || v === "cash") return t("adm.mpay.payCash");
    if (v === "qris") return t("adm.mpay.payQris");
    if (v.startsWith("saldo")) return t("adm.mpay.payBalance");
    return method || "—";
  };

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch(
      `/admin/merchant-payouts?status=${encodeURIComponent(statusFilter)}`,
      { pin },
    );
    setLoading(false);
    if (r.ok) {
      setPayouts(Array.isArray(r.data?.payouts) ? r.data.payouts : []);
      setSummary(r.data?.summary || null);
      setMissingBank(Array.isArray(r.data?.missing_bank) ? r.data.missing_bank : []);
      setPeriodEnd(r.data?.period_end || null);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate() {
    if (generating || !confirm(t("adm.mpay.generateConfirm"))) return;
    setGenerating(true);
    setMsg("");
    const r = await apiFetch("/admin/merchant-payouts/generate", {
      method: "POST",
      pin,
      body: {},
    });
    setGenerating(false);
    if (r.ok) {
      // Ringkasan generate dibaca defensif (nama field bisa bervariasi).
      const d = r.data || {};
      const count = d.created_count ?? d.created ?? d.count ?? 0;
      const total = d.created_total ?? d.total ?? d.total_amount ?? 0;
      setMsg(
        t("adm.mpay.generateSuccess", {
          count,
          total: rupiah(total),
          period: formatDateOnly(d.period_end || periodEnd, lang),
        }),
      );
      await load();
    } else {
      setMsg(t("adm.mpay.generateFailed", { error: r.error || `HTTP ${r.status}` }));
    }
  }

  async function review(p, action) {
    const reason = (note[p.id] || "").trim();
    if (action === "FAILED" && reason.length < 3) {
      setMsg(t("adm.mpay.failedRequired"));
      return;
    }
    if (
      action === "PAID" &&
      !confirm(
        t("adm.mpay.paidConfirm", {
          amount: rupiah(p.amount),
          bank: [p.bank_name, p.account_number].filter(Boolean).join(" "),
          name: p.account_holder || p.merchant_name || p.merchant_id,
        }),
      )
    )
      return;
    setBusy(`${p.id}-${action}`);
    setMsg("");
    const r = await apiFetch(`/admin/merchant-payouts/${p.id}/review`, {
      method: "POST",
      pin,
      body: { action, note: reason || undefined },
    });
    setBusy("");
    if (r.ok) {
      setMsg(
        action === "PAID"
          ? t("adm.mpay.paidSuccess", {
              amount: rupiah(p.amount),
              name: p.merchant_name || p.merchant_id,
            })
          : t("adm.mpay.failedSuccess", { name: p.merchant_name || p.merchant_id }),
      );
      setNote((m) => ({ ...m, [p.id]: "" }));
      await load();
    } else {
      setMsg(t("adm.mpay.actionFailed", { error: r.error || `HTTP ${r.status}` }));
    }
  }

  // Statement satu pencairan — baru dimuat saat dibuka (lazy load).
  const loadStatementFor = useCallback(
    async (payoutId) => {
      if (stmtByPayout[payoutId] || stmtLoading[payoutId]) return;
      setStmtLoading((m) => ({ ...m, [payoutId]: true }));
      const r = await apiFetch(`/admin/merchant-payouts/${payoutId}/statement`, { pin });
      setStmtLoading((m) => ({ ...m, [payoutId]: false }));
      if (r.ok) {
        setStmtByPayout((m) => ({ ...m, [payoutId]: r.data?.statement || r.data || {} }));
        setStmtError((m) => ({ ...m, [payoutId]: "" }));
      } else {
        setStmtError((m) => ({
          ...m,
          [payoutId]: t("adm.mpay.statementFailed", { error: r.error || `HTTP ${r.status}` }),
        }));
      }
    },
    // t berubah tiap render; statement cukup dimuat sekali per payout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pin, stmtByPayout, stmtLoading],
  );

  function toggleStatement(payoutId) {
    const next = !stmtOpen[payoutId];
    setStmtOpen((m) => ({ ...m, [payoutId]: next }));
    if (next) loadStatementFor(payoutId);
  }

  function statementBlock(payoutId) {
    if (stmtLoading[payoutId]) return <p className="lead">{t("adm.mpay.statementLoading")}</p>;
    if (stmtError[payoutId]) return <p className="sheet-hint">{stmtError[payoutId]}</p>;
    const st = stmtByPayout[payoutId];
    if (!st) return null;
    const orders = Array.isArray(st.orders) ? st.orders : [];
    const totals = st.totals || {};
    const totalRow = (label, value, strong = false) => (
      <div
        style={{
          display: "flex", justifyContent: "space-between", gap: "1rem",
          padding: "0.3rem 0", borderBottom: "1px solid #eef2f9",
        }}
      >
        <span className="sheet-hint">{label}</span>
        <span style={{ fontWeight: strong ? 800 : 600 }}>{value}</span>
      </div>
    );
    return (
      <div style={{ marginTop: "0.5rem" }}>
        {orders.length === 0 ? (
          <p className="lead">{t("adm.mpay.statementEmpty")}</p>
        ) : (
          <div className="adm-table-wrap">
            <table className="table" style={{ minWidth: 680 }}>
              <thead>
                <tr>
                  <th>{t("adm.mpay.stOrder")}</th>
                  <th>{t("adm.mpay.stCompletedAt")}</th>
                  <th>{t("adm.mpay.stMethod")}</th>
                  <th>{t("adm.mpay.stFood")}</th>
                  <th>{t("adm.mpay.stCommission")}</th>
                  <th>{t("adm.mpay.stNet")}</th>
                  <th>{t("adm.mpay.stCredited")}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.order_id}>
                    <td style={{ wordBreak: "break-all" }}>{o.order_id}</td>
                    <td>{o.completed_at ? formatDateTime(o.completed_at, lang) : "—"}</td>
                    <td>
                      {paymentLabel(o.payment_method)}
                      {o.is_cash ? ` (${t("adm.mpay.stCash")})` : ""}
                    </td>
                    <td>{rupiah(o.food_total)}</td>
                    <td>
                      −{rupiah(o.commission_amount)}
                      {o.commission_percent != null ? ` (${o.commission_percent}%)` : ""}
                    </td>
                    <td style={{ fontWeight: 700 }}>{rupiah(o.net_amount)}</td>
                    <td>{o.is_cash ? "—" : rupiah(o.credited_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ marginTop: "0.5rem", maxWidth: 480 }}>
          {totalRow(t("adm.mpay.totalOrders"), String(totals.orders ?? orders.length))}
          {totalRow(t("adm.mpay.totalFood"), rupiah(totals.food_total))}
          {totalRow(t("adm.mpay.totalCommission"), `−${rupiah(totals.commission_amount)}`)}
          {totalRow(t("adm.mpay.totalNet"), rupiah(totals.net_total), true)}
          {totalRow(t("adm.mpay.totalCredited"), rupiah(totals.credited_net))}
          {totalRow(t("adm.mpay.totalCash"), rupiah(totals.cash_net))}
          {totalRow(t("adm.mpay.totalPayout"), rupiah(totals.payout_amount), true)}
          {totalRow(t("adm.mpay.totalHeld"), rupiah(totals.held_amount))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="adm-page-head">
        <h1>{t("adm.mpay.title")}</h1>
      </div>
      <p className="lead">{t("adm.mpay.lead")}</p>
      {apiDown && <p className="sheet-hint">{t("adm.mpay.apiDown")}</p>}
      {msg && <p className="sheet-hint" role="status">{msg}</p>}

      {summary && (
        <p className="sheet-hint" style={{ margin: "0 0 0.75rem" }}>
          {t("adm.mpay.periodLine", { date: periodEnd ? formatDateOnly(periodEnd, lang) : "—" })}
        </p>
      )}
      {summary && (
        <div className="adm-kpis">
          <div className="adm-kpi">
            <small>{t("adm.mpay.summaryPending")}</small>
            <strong>{rupiah(summary.pending_total)}</strong>
            <p>{t("adm.mpay.summaryCount", { count: summary.pending_count ?? 0 })}</p>
          </div>
          <div className="adm-kpi">
            <small>{t("adm.mpay.summaryPaid")}</small>
            <strong>{rupiah(summary.paid_total)}</strong>
            <p>{t("adm.mpay.summaryCount", { count: summary.paid_count ?? 0 })}</p>
          </div>
          <div className="adm-kpi">
            <small>{t("adm.mpay.summaryFailed")}</small>
            <strong>{summary.failed_count ?? 0}</strong>
          </div>
        </div>
      )}

      {missingBank.length > 0 && (
        <div
          className="card"
          style={{ marginBottom: "1rem", borderColor: "#f3d27a", background: "#fffaf0" }}
          role="alert"
        >
          <strong>{t("adm.mpay.missingBankTitle")}</strong>
          <p className="sheet-hint" style={{ margin: "0.35rem 0 0.5rem" }}>
            {t("adm.mpay.missingBankLead")}
          </p>
          {missingBank.map((mb) => (
            <div key={mb.merchant_id} className="sheet-hint" style={{ padding: "0.2rem 0" }}>
              <strong>{mb.merchant_name || mb.merchant_id}</strong>{" "}
              <span className={`doc-badge ${merchantStatusClass(mb.merchant_status)}`}>
                {merchantStatusLabel(mb.merchant_status)}
              </span>{" "}
              · {t("adm.mpay.missingBankRow", { amount: rupiah(mb.eligible_amount) })}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <button
          type="button"
          className="btn"
          style={{ minHeight: 44 }}
          disabled={generating}
          onClick={generate}
        >
          {generating ? t("adm.mpay.generating") : t("adm.mpay.generate")}
        </button>
        <a
          className="btn btn-ghost"
          style={{ minHeight: 44 }}
          href="/api/tinulung/admin/merchant-payouts/export?status=PENDING"
          download
        >
          {t("adm.mpay.exportCsv")}
        </a>
      </div>

      <div className="field" style={{ maxWidth: 320 }}>
        <label>{t("adm.mpay.filterLabel")}</label>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="PENDING">{t("adm.mpay.filter.pending")}</option>
          <option value="PAID">{t("adm.mpay.filter.paid")}</option>
          <option value="FAILED">{t("adm.mpay.filter.failed")}</option>
          <option value="ALL">{t("adm.mpay.filter.all")}</option>
        </select>
      </div>

      {loading ? (
        <p className="lead">{t("adm.mpay.loading")}</p>
      ) : payouts.length === 0 ? (
        <p className="lead">{t("adm.mpay.empty")}</p>
      ) : (
        payouts.map((p) => (
          <div className="card" key={p.id} style={{ marginBottom: "1rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "0.5rem",
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong>{p.merchant_name || p.merchant_id}</strong>{" "}
                <span className={`doc-badge ${merchantStatusClass(p.merchant_status)}`}>
                  {merchantStatusLabel(p.merchant_status)}
                </span>{" "}
                <span className={`doc-badge ${statusClass(p.status)}`}>
                  {statusLabel(p.status)}
                </span>
                <div className="sheet-hint">
                  {t("adm.mpay.period", {
                    start: formatDateOnly(p.period_start_date, lang),
                    end: formatDateOnly(p.period_end_date, lang),
                  })}
                </div>
                <div className="sheet-hint">
                  {t("adm.mpay.bank")}: {p.bank_name} · {p.account_number} · {p.account_holder}
                </div>
                <div className="sheet-hint">
                  {t("adm.mpay.createdAt")}: {formatDateTime(p.created_at, lang)}
                  {p.paid_at
                    ? ` · ${t("adm.mpay.paidAt")}: ${formatDateTime(p.paid_at, lang)}`
                    : ""}
                  {p.paid_by ? ` ${t("adm.mpay.paidBy", { name: p.paid_by })}` : ""}
                </div>
                {p.admin_note && (
                  <div className="sheet-hint">
                    {t("adm.mpay.adminNote", { note: p.admin_note })}
                  </div>
                )}
                {p.status === "FAILED" && p.failure_reason && (
                  <div className="sheet-hint" style={{ color: "#9b1c1c", fontWeight: 600 }}>
                    {t("adm.mpay.failureReason", { reason: p.failure_reason })}
                  </div>
                )}
              </div>
              <div style={{ textAlign: "right" }}>
                <small>{t("adm.mpay.amount")}</small>
                <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>{rupiah(p.amount)}</div>
              </div>
            </div>

            {p.status === "PENDING" && (
              <div style={{ marginTop: "0.75rem" }}>
                <div className="field">
                  <label>{t("adm.mpay.noteLabel")}</label>
                  <input
                    type="text"
                    maxLength={500}
                    value={note[p.id] || ""}
                    onChange={(e) => setNote((m) => ({ ...m, [p.id]: e.target.value }))}
                    placeholder={t("adm.mpay.notePh")}
                  />
                </div>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ minHeight: 44 }}
                    disabled={busy === `${p.id}-PAID`}
                    onClick={() => review(p, "PAID")}
                  >
                    {busy === `${p.id}-PAID` ? t("adm.common.saving") : t("adm.mpay.markPaid")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minHeight: 44 }}
                    disabled={busy === `${p.id}-FAILED`}
                    onClick={() => review(p, "FAILED")}
                  >
                    {busy === `${p.id}-FAILED` ? t("adm.common.saving") : t("adm.mpay.markFailed")}
                  </button>
                </div>
              </div>
            )}

            <div style={{ marginTop: "0.75rem" }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => toggleStatement(p.id)}
              >
                {stmtOpen[p.id] ? t("adm.mpay.statementHide") : t("adm.mpay.statementShow")}
              </button>
              {stmtOpen[p.id] && statementBlock(p.id)}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
