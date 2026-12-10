"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, getDriverSession, setDriverSession, DRIVER_DOC_TYPES, driverHeaders, formatDateTime } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import LanguageChip from "../LanguageChip";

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

  if (!driver) {
    return (
      <>
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.75rem" }}>
          <LanguageChip />
        </div>
        <h1>{td("drv.docs.title")}</h1>
        <p className="lead">{td("drv.docs.enterIdLead")}</p>
        <form onSubmit={saveDriverId} className="card" style={{ maxWidth: 480 }}>
          <div className="field"><label>{td("drv.docs.idLabel")}</label><input value={driverIdInput} onChange={(e) => setDriverIdInput(e.target.value)} placeholder={td("drv.docs.idPh")} /></div>
          <button className="btn" type="submit">{td("drv.docs.continue")}</button>
        </form>
        <p>{td("drv.docs.notRegistered")} <Link href="/driver/daftar">{td("drv.docs.registerHere")}</Link></p>
      </>
    );
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.75rem" }}>
        <LanguageChip />
      </div>
      <h1>{td("drv.docs.title")}</h1>
      <p className="lead">{td("drv.docs.lead")}</p>
      {driverStatus && <p>{td("drv.docs.regStatus")} <strong>{driverStatus}</strong>{driverStatus === "APPROVED" ? td("drv.docs.regApproved") : driverStatus === "REJECTED" ? td("drv.docs.regRejected") : td("drv.docs.regPending")}</p>}
      {!loaded && <p>{td("drv.docs.loading")}</p>}
      {msg && <p>{msg}</p>}
      <div className="grid grid-2">
        {DRIVER_DOC_TYPES.map((t) => {
          const file = files[t.id];
          const doc = latest[t.id];
          const status = doc?.status;
          const label = lang === "en" && t.label_en ? t.label_en : t.label;
          const note = lang === "en" && t.note_en ? t.note_en : t.note;
          return (
            <div className="card" key={t.id}>
              <h3>{label} {t.optional && <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>{td("drv.docs.optional")}</span>}</h3>
              <p>{note}</p>
              {status ? (
                <p>
                  <span className={`doc-badge ${status === "APPROVED" ? "doc-approved" : status === "REJECTED" ? "doc-rejected" : status === "EXPIRED" ? "doc-expired" : "doc-pending"}`}>{STATUS_LABEL_KEY[status] ? td(STATUS_LABEL_KEY[status]) : status}</span>
                  {" "}
                  <span style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{formatDateTime(doc.created_at, lang)}{doc.file_name ? ` · ${doc.file_name}` : ""}</span>
                </p>
              ) : (
                <p style={{ fontSize: "0.9rem" }}>{td("drv.docs.notUploaded")}</p>
              )}
              {status === "REJECTED" && doc.rejection_reason && (
                <p style={{ fontSize: "0.9rem", color: "#c0392b" }}>{td("drv.docs.rejectReason", { reason: doc.rejection_reason })}</p>
              )}
              {status === "EXPIRED" && (
                <p style={{ fontSize: "0.9rem", color: "#92400e" }}>{td("drv.docs.expiredNote")}</p>
              )}
              {doc?.download_url && (
                <p><a href={doc.download_url} target="_blank" rel="noreferrer">{td("drv.docs.viewFile")}</a></p>
              )}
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
                {file && <small style={{ color: "#5b6b8c" }}>{td("drv.docs.chosen", { name: file.name, kb: Math.round(file.size / 1024) })}</small>}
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
          );
        })}
      </div>
      <p><Link href="/driver/dashboard">{td("drv.docs.toDashboard")}</Link></p>
    </>
  );
}
