"use client";
import { useCallback, useEffect, useState } from "react";
import AdminPinGate from "../../components/AdminPinGate";
import LanguageSheet from "../../components/LanguageSheet";
import ServiceIcon from "../../components/ServiceIcon";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime, maskPhone, DRIVER_DOC_TYPES } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — verifikasi driver PER DOKUMEN (migrasi 004).
// API:
//   GET  /admin/drivers?status= — daftar driver + docs_summary.
//   GET  /admin/drivers/[id]/documents — dokumen lengkap satu driver
//        (semua baris + terbaru per jenis + alasan penolakan).
//   POST /admin/drivers/[id]/documents/[docId]/review
//        { status: APPROVED|REJECTED|EXPIRED, reason? } — REJECTED
//        wajib disertai alasan. Status driver keseluruhan diturunkan
//        otomatis dari dokumennya (semua 4 wajib APPROVED -> APPROVED).
//   POST /admin/drivers/[id]/suspend — tangguhkan driver (aksi
//        per-driver yang masih berlaku; SUSPENDED tidak dibuka oleh
//        turunan dokumen).
// Aksi approve/reject PER DRIVER yang lama sudah deprecated di API
// (approve menolak bila dokumen belum lengkap) dan tidak lagi dipakai
// halaman ini.
export default function AdminDrivers() {
  return (
    <AdminPinGate>
      {(pin) => <DriversBody pin={pin} />}
    </AdminPinGate>
  );
}

function DriversBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [showLang, setShowLang] = useState(false);
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [drivers, setDrivers] = useState([]);
  const [docsByDriver, setDocsByDriver] = useState({});
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [busy, setBusy] = useState("");
  const [rejectReason, setRejectReason] = useState({});
  const [msg, setMsg] = useState("");

  // Label status dokumen/driver (PENDING/APPROVED/REJECTED/EXPIRED/
  // SUSPENDED) mengikuti bahasa aktif; kode mentah tidak diterjemahkan.
  const docStatusLabel = (code) => {
    const label = t(`adm.drv.docStatus.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code : label;
  };

  const loadDocs = useCallback(async (list) => {
    const entries = await Promise.all(
      list.map(async (d) => {
        const r = await apiFetch(`/admin/drivers/${d.id}/documents`, { pin });
        return [d.id, r.ok ? r.data : null];
      }),
    );
    setDocsByDriver(Object.fromEntries(entries));
  }, [pin]);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch(`/admin/drivers?status=${encodeURIComponent(statusFilter)}`, { pin });
    setLoading(false);
    if (r.ok) {
      const list = Array.isArray(r.data) ? r.data : r.data?.drivers || [];
      setDrivers(list);
      setApiDown(false);
      loadDocs(list);
    } else setApiDown(true);
  }, [pin, statusFilter, loadDocs]);

  useEffect(() => { load(); }, [load]);

  async function review(driverId, docId, status) {
    const key = `${driverId}:${docId}:${status}`;
    const reason = (rejectReason[`${driverId}:${docId}`] || "").trim();
    if (status === "REJECTED" && reason.length < 3) {
      setMsg(t("adm.drv.rejectRequired"));
      return;
    }
    setBusy(key);
    setMsg("");
    const r = await apiFetch(`/admin/drivers/${driverId}/documents/${docId}/review`, {
      method: "POST", pin, body: { status, reason: status === "REJECTED" ? reason : undefined },
    });
    setBusy("");
    if (r.ok) {
      setMsg(`${t("adm.drv.reviewDoc")} ${docId.slice(0, 8)}…: ${docStatusLabel(status)}. ${r.data?.note || ""}`);
      setRejectReason((m) => ({ ...m, [`${driverId}:${docId}`]: "" }));
      load();
    } else {
      setMsg(`${t("adm.common.failed")}: ${r.error === "unavailable" ? t("adm.common.unavailable") : r.error}`);
    }
  }

  async function suspend(driverId, name) {
    if (!confirm(t("adm.drv.suspendConfirm").replace("{name}", name || driverId))) return;
    setBusy(`${driverId}-suspend`);
    setMsg("");
    const r = await apiFetch(`/admin/drivers/${driverId}/suspend`, { method: "POST", pin, body: {} });
    setBusy("");
    if (r.ok) { setMsg(`Driver ${driverId}: ${t("adm.drv.suspended")}`); load(); }
    else setMsg(`${t("adm.common.failed")}: ${r.error === "unavailable" ? t("adm.common.unavailable") : r.error}`);
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="ao-lang" onClick={() => setShowLang(true)} aria-label={t("adm.lang.choose")}>
          <ServiceIcon name="languages" size={18} /> {lang === "en" ? t("adm.lang.en") : t("adm.lang.id")}
        </button>
      </div>
      <LanguageSheet open={showLang} onClose={() => setShowLang(false)} />
      <h1>{t("adm.drv.title")}</h1>
      <p className="lead">{t("adm.drv.lead")}</p>
      <div className="field" style={{ maxWidth: 320 }}>
        <label>{t("adm.drv.filterLabel")}</label>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="PENDING">{t("adm.drv.filter.pending")}</option>
          <option value="APPROVED">{t("adm.drv.filter.approved")}</option>
          <option value="REJECTED">{t("adm.drv.filter.rejected")}</option>
          <option value="SUSPENDED">{t("adm.drv.filter.suspended")}</option>
          <option value="ALL">{t("adm.drv.filter.all")}</option>
        </select>
      </div>
      {msg && <p>{msg}</p>}
      {loading && <p>{t("adm.drv.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.drv.apiDown")}</p>}
      {!loading && !apiDown && drivers.length === 0 && <p>{t("adm.drv.empty")}</p>}
      {drivers.map((d) => {
        const docsData = docsByDriver[d.id];
        const latest = docsData?.latest_by_type || {};
        const allDocs = docsData?.documents || [];
        const allRequiredApproved = DRIVER_DOC_TYPES.filter((docType) => !docType.optional)
          .every((docType) => latest[docType.id]?.status === "APPROVED");
        return (
          <div className="card" key={d.id} style={{ marginBottom: "1rem" }}>
            <p><strong>{d.name || d.id}</strong> · {maskPhone(d.phone)} · {d.vehicle_brand || ""} {d.vehicle_plate ? `· ${d.vehicle_plate}` : ""}</p>
            <p style={{ fontSize: "0.9rem" }}>{t("adm.drv.registered")}: {formatDateTime(d.created_at, lang)} · {t("adm.drv.status")}: {docStatusLabel(d.status || "PENDING")} · {t("adm.drv.rating")}: {d.rating_avg != null ? `${d.rating_avg} (${d.rating_count} ${t("adm.drv.reviews")})` : "—"}</p>
            {!docsData && <p style={{ fontSize: "0.9rem" }}>{t("adm.drv.docsLoading")}</p>}
            {docsData && (
              <>
                <table className="table">
                  <thead><tr><th>{t("adm.drv.thDoc")}</th><th>{t("adm.drv.thStatus")}</th><th>{t("adm.drv.thFile")}</th><th>{t("adm.drv.thAction")}</th></tr></thead>
                  <tbody>
                    {DRIVER_DOC_TYPES.map((docType) => {
                      const doc = latest[docType.id];
                      const isLatest = doc;
                      return (
                        <tr key={docType.id}>
                          <td>{lang === "en" ? (docType.label_en || docType.label) : docType.label}{docType.optional ? ` ${t("adm.drv.optional")}` : ""}</td>
                          <td>{doc ? <span className={`doc-badge ${doc.status === "APPROVED" ? "doc-approved" : doc.status === "REJECTED" ? "doc-rejected" : doc.status === "EXPIRED" ? "doc-expired" : "doc-pending"}`}>{docStatusLabel(doc.status)}</span> : t("adm.drv.notUploaded")}</td>
                          <td style={{ fontSize: "0.9rem" }}>
                            {doc?.download_url && <a href={doc.download_url} target="_blank" rel="noreferrer">{t("adm.drv.viewFile")}{doc.file_name ? ` (${doc.file_name})` : ""}</a>}
                            {doc?.file_url && !doc?.download_url && <a href={doc.file_url} target="_blank" rel="noreferrer">{t("adm.drv.oldFileLink")}</a>}
                            {!doc?.download_url && !doc?.file_url && "—"}
                            {doc?.status === "REJECTED" && doc.rejection_reason && <><br />{t("adm.drv.reason")} {doc.rejection_reason}</>}
                            {doc?.reviewed_at && <><br /><span style={{ color: "#5b6b8c" }}>{t("adm.drv.reviewedAt")} {formatDateTime(doc.reviewed_at, lang)}</span></>}
                          </td>
                          <td>
                            {isLatest && doc.status !== "APPROVED" && (
                              <span style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                                <button
                                  type="button" className="btn"
                                  disabled={busy === `${d.id}:${doc.id}:APPROVED`}
                                  onClick={() => review(d.id, doc.id, "APPROVED")}
                                >
                                  {busy === `${d.id}:${doc.id}:APPROVED` ? t("adm.common.saving") : t("adm.drv.approve")}
                                </button>
                                <input
                                  type="text"
                                  placeholder={t("adm.drv.rejectPlaceholder")}
                                  value={rejectReason[`${d.id}:${doc.id}`] || ""}
                                  onChange={(e) => setRejectReason((m) => ({ ...m, [`${d.id}:${doc.id}`]: e.target.value }))}
                                  style={{ maxWidth: 200 }}
                                />
                                <button
                                  type="button" className="btn btn-ghost"
                                  disabled={busy === `${d.id}:${doc.id}:REJECTED`}
                                  onClick={() => review(d.id, doc.id, "REJECTED")}
                                >
                                  {busy === `${d.id}:${doc.id}:REJECTED` ? t("adm.common.saving") : t("adm.drv.reject")}
                                </button>
                                <button
                                  type="button" className="btn btn-ghost"
                                  disabled={busy === `${d.id}:${doc.id}:EXPIRED`}
                                  onClick={() => review(d.id, doc.id, "EXPIRED")}
                                >
                                  {t("adm.drv.expired")}
                                </button>
                              </span>
                            )}
                            {isLatest && doc.status === "APPROVED" && <span style={{ fontSize: "0.9rem", color: "#0a7d3b" }}>{t("adm.drv.approvedBadge")}</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {allDocs.length > Object.keys(latest).length && (
                  <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{t("adm.drv.oldVersions").replace("{n}", String(allDocs.length - Object.keys(latest).length))}</p>
                )}
              </>
            )}
            {!allRequiredApproved && (
              <p style={{ fontSize: "0.9rem", color: "#92400e" }}>{t("adm.drv.notAllApproved")}</p>
            )}
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
              <button type="button" className="btn btn-ghost" disabled={busy === `${d.id}-suspend`} onClick={() => suspend(d.id, d.name)}>
                {busy === `${d.id}-suspend` ? t("adm.common.saving") : t("adm.drv.suspendBtn")}
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
