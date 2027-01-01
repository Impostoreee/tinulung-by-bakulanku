"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — antrean review + daftar blokir fake-order hybrid (054).
// Laporan pertama: batasan sementara + review di sini (konfirmasi
// fake = blokir permanen, tolak laporan = batasan terangkat).
// Blokir permanen bisa dibuka admin, wajib alasan.
export default function AdminBlocklist() {
  return (
    <AdminShell>
      {(pin) => <BlocklistBody pin={pin} />}
    </AdminShell>
  );
}

function BlocklistBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key, vars) => {
    let s = tAdmin(lang, key);
    if (vars) {
      for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    }
    return s;
  };
  const [rows, setRows] = useState(null);
  const [reports, setReports] = useState([]);
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [reasons, setReasons] = useState({});

  const load = useCallback(async () => {
    const r = await apiFetch("/admin/blocklist", { pin });
    if (r.ok) {
      setRows(Array.isArray(r.data?.blocklist) ? r.data.blocklist : []);
      setReports(Array.isArray(r.data?.reports) ? r.data.reports : []);
    }
    else {
      setRows(null);
      setMsg(String(r.error || tAdmin(lang, "adm.blk.loadFailed")));
    }
  }, [pin, lang]);

  useEffect(() => { load(); }, [load]);

  async function unblock(row) {
    const reason = String(reasons[row.id] || "").trim();
    if (reason.length < 3) {
      setMsg(t("adm.blk.reasonRequired"));
      return;
    }
    setBusyId(row.id);
    const r = await apiFetch(`/admin/blocklist/${row.id}/unblock`, {
      method: "POST",
      pin,
      body: { reason },
    });
    setBusyId(null);
    if (r.ok) {
      setMsg(t("adm.blk.unblocked"));
      load();
    } else {
      setMsg(String(r.error || t("adm.blk.unblockFailed")));
    }
  }

  async function review(report, decision) {
    const reason = String(reasons[`review-${report.id}`] || "").trim();
    if (reason.length < 3) {
      setMsg(t("adm.blk.reviewReasonRequired"));
      return;
    }
    setBusyId(report.id);
    const r = await apiFetch(`/admin/fake-reports/${report.id}/review`, {
      method: "POST",
      pin,
      body: { decision, reason },
    });
    setBusyId(null);
    if (r.ok) {
      setMsg(t("adm.blk.reviewed"));
      load();
    } else {
      setMsg(String(r.error || t("adm.blk.reviewFailed")));
    }
  }

  const reasonLabel = (code) => {
    const label = t(`adm.blk.reason.${code}`);
    return label.startsWith("adm.blk.") ? code : label;
  };

  return (
    <div>
      <h1>{t("adm.blk.title")}</h1>
      <p>{t("adm.blk.lead")}</p>
      {msg && <p role="status">{msg}</p>}
      <h2>{t("adm.blk.reviewTitle")}</h2>
      {reports.filter((r) => r.review_status === "PENDING").length === 0 ? (
        <p>{t("adm.blk.reviewEmpty")}</p>
      ) : (
        reports.filter((r) => r.review_status === "PENDING").map((report) => (
          <article key={report.id} style={{ border: "1px solid #d7e0f2", borderRadius: 16, padding: 14, margin: "10px 0" }}>
            <p><strong>{report.customer_name || t("adm.blk.customer")}</strong> · {t("adm.blk.pending")}</p>
            <p>{report.customer_email || ""} {report.customer_phone || ""}</p>
            <p>
              {report.driver_name ? t("adm.blk.reportedByDriver", { name: report.driver_name }) : t("adm.blk.reportedBy")}
              {report.created_at ? ` · ${formatDateTime(report.created_at, lang)}` : ""}
              {report.reason ? ` · ${reasonLabel(report.reason)}` : ""}
            </p>
            {report.note && <p>{t("adm.blk.note")} {report.note}</p>}
            {report.order_id && <p>{t("adm.blk.order")} {report.order_id}</p>}
            {(report.order_restricted_until || report.restriction_until) && (
              <p>{t("adm.blk.restrictedUntil")} {formatDateTime(report.order_restricted_until || report.restriction_until, lang)}</p>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                style={{ flex: 1, minWidth: 200, padding: 10, borderRadius: 12, border: "1.5px solid #d7e0f2", fontSize: 16 }}
                placeholder={t("adm.blk.reviewReasonPlaceholder")}
                value={reasons[`review-${report.id}`] || ""}
                onChange={(e) => setReasons((st) => ({ ...st, [`review-${report.id}`]: e.target.value }))}
              />
              <button
                type="button"
                disabled={busyId === report.id}
                onClick={() => review(report, "CONFIRM")}
                style={{ padding: "10px 18px", borderRadius: 999, border: "none", background: "linear-gradient(120deg,#274ba7,#1b9bff)", color: "#fff", fontWeight: 800 }}
              >
                {t("adm.blk.confirmBtn")}
              </button>
              <button
                type="button"
                disabled={busyId === report.id}
                onClick={() => review(report, "DISMISS")}
                style={{ padding: "10px 18px", borderRadius: 999, border: "1.5px solid #274ba7", background: "#fff", color: "#274ba7", fontWeight: 800 }}
              >
                {t("adm.blk.dismissBtn")}
              </button>
            </div>
          </article>
        ))
      )}
      <h2>{t("adm.blk.blocklistTitle")}</h2>
      {rows === null ? (
        <p>{t("adm.blk.loading")}</p>
      ) : rows.length === 0 ? (
        <p>{t("adm.blk.empty")}</p>
      ) : (
        rows.map((row) => (
          <article key={row.id} style={{ border: "1px solid #d7e0f2", borderRadius: 16, padding: 14, margin: "10px 0" }}>
            <p><strong>{row.customer_name || t("adm.blk.customer")}</strong> · {row.active ? t("adm.blk.blocked") : t("adm.blk.unblockedStatus")}</p>
            <p>{row.customer_email || ""} {row.customer_phone || ""}</p>
            <p>
              {row.driver_name ? t("adm.blk.reportedByDriver", { name: row.driver_name }) : t("adm.blk.reportedBy")}
              {row.reported_at ? ` · ${formatDateTime(row.reported_at, lang)}` : ""}
              {row.reason ? ` · ${reasonLabel(row.reason)}` : ""}
            </p>
            {row.note && <p>{t("adm.blk.note")} {row.note}</p>}
            {row.order_id && <p>{t("adm.blk.order")} {row.order_id}</p>}
            <p style={{ wordBreak: "break-all", fontSize: 13 }}>
              {t("adm.blk.device")} {row.device_id || "—"} · {t("adm.blk.fingerprint")} {row.fingerprint || "—"} · {t("adm.blk.ip")} {row.ip_address || "—"}
            </p>
            {row.active ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  style={{ flex: 1, minWidth: 200, padding: 10, borderRadius: 12, border: "1.5px solid #d7e0f2", fontSize: 16 }}
                  placeholder={t("adm.blk.reasonPlaceholder")}
                  value={reasons[row.id] || ""}
                  onChange={(e) => setReasons((s) => ({ ...s, [row.id]: e.target.value }))}
                />
                <button
                  type="button"
                  disabled={busyId === row.id}
                  onClick={() => unblock(row)}
                  style={{ padding: "10px 18px", borderRadius: 999, border: "none", background: "linear-gradient(120deg,#274ba7,#1b9bff)", color: "#fff", fontWeight: 800 }}
                >
                  {t("adm.blk.unblockBtn")}
                </button>
              </div>
            ) : (
              <p>{t("adm.blk.unblockedAt")} {row.unblocked_at ? formatDateTime(row.unblocked_at, lang) : ""} — {row.unblock_reason || ""}</p>
            )}
          </article>
        ))
      )}
    </div>
  );
}
