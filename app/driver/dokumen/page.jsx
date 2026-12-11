"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, getDriverSession, setDriverSession, DRIVER_DOC_TYPES, driverHeaders, formatDateTime } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";

// Dokumen driver: 6 jenis (KTP, SIM, STNK, FOTO_KENDARAAN, FOTO_WAJAH wajib;
// SKCK opsional — ditulis jelas).
//   Upload: file dipilih lalu dikirim LANGSUNG ke server sebagai
//     multipart/form-data ke POST /api/tinulung/drivers/[id]/documents
//     (JPG/PNG/WebP/PDF, maks 5 MB). File tersimpan di database server
//     — bukan tautan, bukan penyimpanan driver sendiri — dan hanya
//     bisa dibuka driver pemilik + admin.
//   Status: dibaca dari server (GET .../documents) — status TERBARU
//     per jenis + alasan penolakan bila ditolak. Upload ulang dokumen
//     yang ditolak membuat statusnya PENDING lagi.
//   Unduh: tautan download_url (route /file, butuh sesi) untuk melihat
//     file yang sudah tersimpan.
//
// Dua bahasa (10 Des 2026, i18n batch kedua): kamus drv.* di
// app/lib/i18n/driver.js lewat helper td(); label/catatan tiap jenis
// dokumen memakai field label_en/note_en dari DRIVER_DOC_TYPES bila
// bahasa aktif English; tanggal lewat formatDateTime(..., lang).
// Ikon kotak per jenis dokumen (gaya pratinjau Paket C).
const DOC_ICONS = {
  KTP: (<><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><circle cx="8" cy="11" r="2.2" /><path d="M5.2 16.4c.7-1.4 4.9-1.4 5.6 0M14 9.5h4.5M14 13h4.5" /></>),
  SIM: (<><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><circle cx="8" cy="11" r="2.2" /><path d="M14 9.5h4.5M14 13h4.5M5.5 16.5h13" /></>),
  STNK: (<><path d="M6 2.5h8L19 8v13.5H6Z" /><path d="M13.5 2.5V8H19M9 12.5h6M9 16h6" /></>),
  FOTO_KENDARAAN: (<><path d="M4 16.5 5.6 9.8A2 2 0 0 1 7.5 8.3h9a2 2 0 0 1 1.9 1.5L20 16.5" /><path d="M3 16.5h18v3h-2.2M3 19.5h2.2" /><circle cx="7" cy="19.5" r="1.8" /><circle cx="17" cy="19.5" r="1.8" /></>),
  FOTO_WAJAH: (<><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20c1.2-3.4 4-5 7.5-5s6.3 1.6 7.5 5" /></>),
  SKCK: (<><path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z" /><path d="m9 11.5 2 2 4-4" /></>),
};
const DOC_ICON_FALLBACK = (<><path d="M6 2.5h8L19 8v13.5H6Z" /><path d="M13.5 2.5V8H19" /></>);

const STATUS_LABEL_KEY = {
  PENDING: "drv.docs.status.pending",
  APPROVED: "drv.docs.status.approved",
  REJECTED: "drv.docs.status.rejected",
  EXPIRED: "drv.docs.status.expired",
};

export default function DriverDokumen() {
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [driver, setDriver] = useState(null);
  const [driverIdInput, setDriverIdInput] = useState("");
  const [files, setFiles] = useState({}); // type -> File
  const [latest, setLatest] = useState({}); // type -> dokumen terbaru dari server
  const [driverStatus, setDriverStatus] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [sending, setSending] = useState(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const s = getDriverSession();
    if (s) setDriver(s);
  }, []);

  const loadStatus = useCallback(async (driverId) => {
    const r = await apiFetch(`/drivers/${driverId}/documents`, { headers: driverHeaders() });
    setLoaded(true);
    if (r.ok) {
      setLatest(r.data?.latest_by_type || {});
      setDriverStatus(r.data?.driver_status || "");
    }
  }, []);

  useEffect(() => {
    if (driver?.id) loadStatus(driver.id);
  }, [driver, loadStatus]);

  function saveDriverId(e) {
    e.preventDefault();
    const id = driverIdInput.trim();
    if (!id) return;
    setDriverSession({ id });
    setDriver({ id });
  }

  async function submit(typeId) {
    const file = files[typeId];
    if (!file) {
      setMsg(td("drv.docs.noFile"));
      return;
    }
    setSending(typeId);
    setMsg("");
    const form = new FormData();
    form.append("doc_type", typeId);
    form.append("file", file);
    let res;
    try {
      res = await fetch(`/api/tinulung/drivers/${driver.id}/documents`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
    } catch {
      setSending(null);
      setMsg(td("drv.docs.sendFail"));
      return;
    }
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    setSending(null);
    if (res.ok && raw?.ok) {
      setMsg(td("drv.docs.saved", { type: typeId }));
      setFiles((m) => ({ ...m, [typeId]: null }));
      loadStatus(driver.id);
    } else if (res.status === 401) {
      setMsg(td("drv.docs.sessionExpired"));
    } else {
      setMsg(td("drv.docs.uploadFailed", { error: raw?.error || `HTTP ${res.status}` }));
    }
  }

  const backArrow = (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );

  if (!driver) {
    return (
      <div className="drv2-page drv2-docs">
        <div className="drv2-docs-head">
          <Link href="/" className="drv2-back" aria-label={td("drv.login.back")}>{backArrow}</Link>
          <h2 className="drv2-docs-title">{td("drv.docs.title")}</h2>
        </div>
        <p className="lead">{td("drv.docs.enterIdLead")}</p>
        <form onSubmit={saveDriverId} className="card" style={{ maxWidth: 480 }}>
          <div className="field"><label>{td("drv.docs.idLabel")}</label><input value={driverIdInput} onChange={(e) => setDriverIdInput(e.target.value)} placeholder={td("drv.docs.idPh")} /></div>
          <button className="btn" type="submit">{td("drv.docs.continue")}</button>
        </form>
        <p>{td("drv.docs.notRegistered")} <Link href="/daftar">{td("drv.docs.registerHere")}</Link></p>
      </div>
    );
  }

  return (
    <div className="drv2-page drv2-docs">
      <div className="drv2-docs-head">
        <Link href="/dashboard" className="drv2-back" aria-label={td("drv.earn.back")}>{backArrow}</Link>
        <h2 className="drv2-docs-title">{td("drv.docs.title")}</h2>
      </div>
      <p className="lead">{td("drv.docs.lead")}</p>
      {driverStatus && (
        <p className="drv2-docs-status">
          {td("drv.docs.regStatus")} <strong>{driverStatus}</strong>
          {driverStatus === "APPROVED" ? td("drv.docs.regApproved") : driverStatus === "REJECTED" ? td("drv.docs.regRejected") : td("drv.docs.regPending")}
        </p>
      )}
      <div className="drv2-docs-rule">
        <p className="drv2-docs-rule-title">{td("drv.docs.avatarRuleTitle")}</p>
        <p>{td("drv.docs.avatarRuleNote")}</p>
      </div>
      {!loaded && <p className="lead">{td("drv.docs.loading")}</p>}
      {msg && <p className="drv2-docs-status">{msg}</p>}
      <div className="drv2-docs-list">
        {DRIVER_DOC_TYPES.map((t) => {
          const file = files[t.id];
          const doc = latest[t.id];
          const status = doc?.status;
          const label = lang === "en" && t.label_en ? t.label_en : t.label;
          const note = lang === "en" && t.note_en ? t.note_en : t.note;
          return (
            <div className="drv2-doc-row" key={t.id}>
              <div className="drv2-doc-head">
                <span className="drv2-doc-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    {DOC_ICONS[t.id] || DOC_ICON_FALLBACK}
                  </svg>
                </span>
                <span className="drv2-doc-main">
                  <span className="drv2-doc-title">
                    {label}
                    {t.optional && <span className="drv2-doc-chip blue">{td("drv.docs.optional")}</span>}
                  </span>
                  <span className="drv2-doc-sub">{note}</span>
                </span>
                <span className={`drv2-doc-chip ${status === "APPROVED" ? "ok" : status === "PENDING" ? "warn" : status ? "bad" : "blue"}`}>
                  {status
                    ? (STATUS_LABEL_KEY[status] ? td(STATUS_LABEL_KEY[status]) : status)
                    : td("drv.account.notUploaded")}
                </span>
              </div>
              {status ? (
                <p className="drv2-doc-meta">
                  {formatDateTime(doc.created_at, lang)}{doc.file_name ? ` · ${doc.file_name}` : ""}
                </p>
              ) : null}
              {status === "REJECTED" && doc.rejection_reason && (
                <p className="drv2-doc-reject">{td("drv.docs.rejectReason", { reason: doc.rejection_reason })}</p>
              )}
              {status === "EXPIRED" && (
                <p className="drv2-doc-expired">{td("drv.docs.expiredNote")}</p>
              )}
              {doc?.download_url && (
                <p className="drv2-doc-view"><a href={doc.download_url} target="_blank" rel="noreferrer">{td("drv.docs.viewFile")}</a></p>
              )}
              <div className="drv2-doc-upload">
                <div className="field">
                  <label>{status ? td("drv.docs.reuploadLabel") : td("drv.docs.uploadLabel")}</label>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setFiles((m) => ({ ...m, [t.id]: f }));
                    }}
                  />
                  {file && <small style={{ color: "#5b6b80" }}>{td("drv.docs.chosen", { name: file.name, kb: Math.round(file.size / 1024) })}</small>}
                </div>
                <button
                  type="button"
                  className="btn"
                  disabled={sending === t.id || !file}
                  onClick={() => submit(t.id)}
                >
                  {sending === t.id ? td("drv.docs.uploading") : status ? td("drv.docs.reupload") : td("drv.docs.upload")}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p><Link href="/dashboard">{td("drv.docs.toDashboard")}</Link></p>
    </div>
  );
}
