"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — penarikan saldo driver (Andrea 11 Des 2026).
// Daftar permintaan penarikan (driver minta lewat portal driver).
// Transfer bank dilakukan admin SECARA MANUAL di luar aplikasi,
// lalu admin menandai dibayar di sini (saldo driver terpotong saat
// itu juga). Tolak wajib disertai alasan singkat.
// API:
//   GET  /admin/payouts?status=REQUESTED|PAID|REJECTED|ALL
//   POST /admin/payouts/[id]/review { action: "PAID"|"REJECTED", note? }
export default function AdminPayouts() {
  return (
    <AdminShell>
      {(pin) => <PayoutsBody pin={pin} />}
    </AdminShell>
  );
}

function rupiah(n) {
  return `Rp${(Number(n) || 0).toLocaleString("id-ID")}`;
}

function PayoutsBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [statusFilter, setStatusFilter] = useState("REQUESTED");
  const [payouts, setPayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({});

  const statusLabel = (code) => {
    const label = t(`adm.pay.filter.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code : label;
  };
  const statusClass = (code) =>
    code === "PAID"
      ? "doc-approved"
      : code === "REJECTED"
        ? "doc-rejected"
        : "doc-pending";

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch(
      `/admin/payouts?status=${encodeURIComponent(statusFilter)}`,
      { pin },
    );
    setLoading(false);
    if (r.ok) {
      setPayouts(Array.isArray(r.data?.payouts) ? r.data.payouts : []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function review(p, action) {
    const reason = (note[p.id] || "").trim();
    if (action === "REJECTED" && reason.length < 3) {
      setMsg(t("adm.pay.rejectRequired"));
      return;
    }
    if (
      action === "PAID" &&
      !confirm(
        t("adm.pay.paidConfirm")
          .replace("{amount}", (Number(p.amount) || 0).toLocaleString("id-ID"))
          .replace("{name}", p.driver_name || p.driver_id),
      )
    )
      return;
    setBusy(`${p.id}-${action}`);
    setMsg("");
    const r = await apiFetch(`/admin/payouts/${p.id}/review`, {
      method: "POST",
      pin,
      body: { action, note: reason || undefined },
    });
    setBusy("");
    if (r.ok) {
      setMsg(
        action === "PAID"
          ? t("adm.pay.paidSuccess")
              .replace("{amount}", (Number(p.amount) || 0).toLocaleString("id-ID"))
              .replace("{name}", p.driver_name || p.driver_id)
              .replace("{balance}", (Number(r.data?.balance) || 0).toLocaleString("id-ID"))
          : t("adm.pay.rejectedSuccess").replace(
              "{name}",
              p.driver_name || p.driver_id,
            ),
      );
      setNote((m) => ({ ...m, [p.id]: "" }));
      await load();
    } else {
      setMsg(
        `${t("adm.common.failed")}: ${r.error === "unavailable" ? t("adm.common.unavailable") : r.error}`,
      );
    }
  }

  return (
    <div>
      <div className="adm-page-head">
        <h1>{t("adm.pay.title")}</h1>
      </div>
      <p className="lead">{t("adm.pay.lead")}</p>
      {apiDown && <p className="sheet-hint">{t("adm.pay.apiDown")}</p>}
      {msg && <p className="sheet-hint">{msg}</p>}
      <div className="field" style={{ maxWidth: 320 }}>
        <label>{t("adm.pay.filterLabel")}</label>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="REQUESTED">{t("adm.pay.filter.requested")}</option>
          <option value="PAID">{t("adm.pay.filter.paid")}</option>
          <option value="REJECTED">{t("adm.pay.filter.rejected")}</option>
          <option value="ALL">{t("adm.pay.filter.all")}</option>
        </select>
      </div>
      {loading ? (
        <p className="lead">{t("adm.ov.loading")}</p>
      ) : payouts.length === 0 ? (
        <p className="lead">{t("adm.pay.empty")}</p>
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
                <strong>{p.driver_name || p.driver_id}</strong>{" "}
                <span className={`doc-badge ${statusClass(p.status)}`}>
                  {statusLabel(p.status)}
                </span>
                <div className="sheet-hint">
                  {p.driver_phone}
                  {p.driver_vehicle ? ` · ${p.driver_vehicle}` : ""}
                </div>
                <div className="sheet-hint">
                  {t("adm.pay.bank")}: {p.bank_name} · {p.account_number} ·{" "}
                  {p.account_holder}
                </div>
                <div className="sheet-hint">
                  {t("adm.pay.requestedAt")}: {formatDateTime(p.requested_at, lang)}
                  {p.reviewed_at
                    ? ` · ${t("adm.pay.reviewedAt")}: ${formatDateTime(p.reviewed_at, lang)}`
                    : ""}
                </div>
                {p.admin_note && (
                  <div className="sheet-hint">
                    {t("adm.pay.adminNote")}: {p.admin_note}
                  </div>
                )}
              </div>
              <div style={{ textAlign: "right" }}>
                <small>{t("adm.pay.amount")}</small>
                <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                  {rupiah(p.amount)}
                </div>
              </div>
            </div>
            {p.status === "REQUESTED" && (
              <div style={{ marginTop: "0.75rem" }}>
                <div className="field">
                  <label>{t("adm.pay.noteLabel")}</label>
                  <input
                    type="text"
                    maxLength={500}
                    value={note[p.id] || ""}
                    onChange={(e) =>
                      setNote((m) => ({ ...m, [p.id]: e.target.value }))
                    }
                    placeholder={t("adm.pay.notePh")}
                  />
                </div>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy === `${p.id}-PAID`}
                    onClick={() => review(p, "PAID")}
                  >
                    {busy === `${p.id}-PAID`
                      ? t("adm.common.saving")
                      : t("adm.pay.markPaid")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy === `${p.id}-REJECTED`}
                    onClick={() => review(p, "REJECTED")}
                  >
                    {busy === `${p.id}-REJECTED`
                      ? t("adm.common.saving")
                      : t("adm.pay.reject")}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
