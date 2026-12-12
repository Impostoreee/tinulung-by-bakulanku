"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime, maskPhone, DRIVER_DOC_TYPES } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";
import { docRequiresExpiry, normalizeDocExpiryDate, jakartaToday } from "../../lib/tinulung-doc-expiry";

// Admin — verifikasi driver PER DOKUMEN (migrasi 004).
// Daftar hanya menampilkan kartu ringkas per driver (nama, HP,
// kendaraan, tanggal daftar, status, rating); detail dokumen baru
// dimuat saat kartu diketuk (lazy load). Setelah satu dokumen
// di-review, status driver diturunkan ulang server dan driver yang
// statusnya berubah LANGSUNG dipindah dari daftar filter ini ke
// Driver yang sudah APPROVED tampil sebagai kartu online saja
// (status online + terakhir online, tanpa dropdown dokumen);
// dropdown dokumen hanya untuk driver yang masih diverifikasi
// (PENDING/REJECTED).
// API:
//   GET  /admin/drivers?status= — daftar driver + docs_summary.
//   GET  /admin/drivers/[id]/documents — dokumen lengkap satu driver
//        (semua baris + terbaru per jenis + alasan penolakan).
//   POST /admin/drivers/[id]/documents/[docId]/review
//        { status: APPROVED|REJECTED|EXPIRED, reason? } — REJECTED
//        wajib disertai alasan. Status driver keseluruhan diturunkan
//        otomatis dari dokumennya (semua 5 wajib APPROVED -> APPROVED).
//   POST /admin/drivers/[id]/suspend — tangguhkan driver (aksi
//        per-driver yang masih berlaku; SUSPENDED tidak dibuka oleh
//        turunan dokumen).
//   POST /admin/drivers/[id]/category { vehicle_category } — ubah
//        kelas kendaraan driver yang sudah terdaftar (Paket 4,
//        11 Des 2026; admin saja — driver tidak bisa mengubah kelas
//        sendiri dari Edit Profil). Validasi server: xl hanya MOBIL,
//        comfort hanya MOTOR. Berlaku untuk dispatch berikutnya.
// Aksi approve/reject PER DRIVER yang lama sudah deprecated di API
// (approve menolak bila dokumen belum lengkap) dan tidak lagi dipakai
// halaman ini.
export default function AdminDrivers() {
  return (
    <AdminShell>
      {(pin) => <DriversBody pin={pin} />}
    </AdminShell>
  );
}

function DriversBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [search, setSearch] = useState("");
  const [drivers, setDrivers] = useState([]);
  const [docsByDriver, setDocsByDriver] = useState({});
  const [expanded, setExpanded] = useState({});
  const [docsLoading, setDocsLoading] = useState({});
  const docsLoadedRef = useRef(new Set());
  const docsLoadingRef = useRef(new Set());
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [busy, setBusy] = useState("");
  const [rejectReason, setRejectReason] = useState({});
  const [expiryValue, setExpiryValue] = useState({}); // `${driverId}:${docId}` -> tanggal
  const [catValue, setCatValue] = useState({});
  const [msg, setMsg] = useState("");

  // Label status dokumen/driver (PENDING/APPROVED/REJECTED/EXPIRED/
  // SUSPENDED) mengikuti bahasa aktif; kode mentah tidak diterjemahkan.
  const docStatusLabel = (code) => {
    const label = t(`adm.drv.docStatus.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code : label;
  };

  const filterLabel = (code) => {
    const label = t(`adm.drv.filter.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code : label;
  };

  function toggleExpand(driverId) {
    setExpanded((m) => ({ ...m, [driverId]: !m[driverId] }));
  }

  // Dokumen satu driver — baru dimuat saat kartunya dibuka (bukan
  // sekaligus untuk semua driver), supaya daftar tetap ringan.
  const loadDocsFor = useCallback(async (driverId, { force = false } = {}) => {
    if (docsLoadingRef.current.has(driverId)) return;
    if (!force && docsLoadedRef.current.has(driverId)) return;
    docsLoadingRef.current.add(driverId);
    setDocsLoading((m) => ({ ...m, [driverId]: true }));
    const r = await apiFetch(`/admin/drivers/${driverId}/documents`, { pin });
    docsLoadingRef.current.delete(driverId);
    setDocsLoading((m) => ({ ...m, [driverId]: false }));
    if (r.ok) {
      docsLoadedRef.current.add(driverId);
      setDocsByDriver((m) => ({ ...m, [driverId]: r.data }));
    }
  }, [pin]);

  // Kartu yang terbuka tapi dokumennya belum termuat (mis. kembali
  // dari filter lain) dimuat di sini.
  useEffect(() => {
    drivers.forEach((d) => {
      if (expanded[d.id] && !docsByDriver[d.id] && !docsLoading[d.id]) loadDocsFor(d.id);
    });
  }, [drivers, expanded, docsByDriver, docsLoading, loadDocsFor]);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch(`/admin/drivers?status=${encodeURIComponent(statusFilter)}${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ""}`, { pin });
    setLoading(false);
    if (r.ok) {
      const list = Array.isArray(r.data) ? r.data : r.data?.drivers || [];
      setDrivers(list);
      setApiDown(false);
      // Buang cache dokumen driver yang sudah tidak ada di daftar ini
      // (mis. baru saja pindah filter setelah diverifikasi).
      const ids = new Set(list.map((d) => d.id));
      setDocsByDriver((m) => Object.fromEntries(Object.entries(m).filter(([k]) => ids.has(k))));
      docsLoadedRef.current = new Set([...docsLoadedRef.current].filter((id) => ids.has(id)));
    } else setApiDown(true);
  }, [pin, statusFilter, search]);

  useEffect(() => { load(); }, [load]);

  async function review(driverId, docId, status, docType, currentExpiry) {
    const key = `${driverId}:${docId}:${status}`;
    const reason = (rejectReason[`${driverId}:${docId}`] || "").trim();
    // SIM/STNK tidak bisa disetujui tanpa masa berlaku sah (audit 11)
    // — server menegakkan yang sama; admin mengisi tanggalnya di sini
    // bila dokumen lama belum punya tanggal.
    const expiry = expiryValue[`${driverId}:${docId}`] || normalizeDocExpiryDate(currentExpiry) || "";
    if (status === "APPROVED" && docRequiresExpiry(docType) && (!expiry || expiry < jakartaToday())) {
      setMsg(t("adm.drv.expiryMissing"));
      return;
    }
    if (status === "REJECTED" && reason.length < 3) {
      setMsg(t("adm.drv.rejectRequired"));
      return;
    }
    setBusy(key);
    setMsg("");
    const r = await apiFetch(`/admin/drivers/${driverId}/documents/${docId}/review`, {
      method: "POST", pin, body: { status, reason: status === "REJECTED" ? reason : undefined, expires_at: status === "APPROVED" && expiry ? expiry : undefined },
    });
    setBusy("");
    if (r.ok) {
      const newStatus = r.data?.driver_status;
      const moved = Boolean(newStatus) && statusFilter !== "ALL" && newStatus !== statusFilter;
      const driverName = drivers.find((d) => d.id === driverId)?.name || driverId;
      if (moved) {
        // Driver pindah filter: hapus dari daftar ini SEKARANG (status
        // baru dikembalikan server dalam transaksi yang sama), lalu
        // muat ulang daftar untuk konfirmasi — jangan sampai driver
        // yang sudah disetujui/ditolak masih tampil di Menunggu
        // verifikasi.
        setDrivers((prev) => prev.filter((d) => d.id !== driverId));
        setExpanded((m) => { const n = { ...m }; delete n[driverId]; return n; });
        setDocsByDriver((m) => { const n = { ...m }; delete n[driverId]; return n; });
        docsLoadedRef.current.delete(driverId);
        setMsg(`${driverName}: ${docStatusLabel(newStatus)} — ${t("adm.drv.movedTo").replace("{filter}", filterLabel(newStatus))}`);
      } else {
        setMsg(`${t("adm.drv.reviewDoc")} ${docId.slice(0, 8)}…: ${docStatusLabel(status)}. ${r.data?.note || ""}`);
      }
      setRejectReason((m) => ({ ...m, [`${driverId}:${docId}`]: "" }));
      await load();
      if (!moved) loadDocsFor(driverId, { force: true });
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
    if (r.ok) {
      // Driver pindah ke filter Ditangguhkan.
      if (statusFilter !== "ALL" && statusFilter !== "SUSPENDED") {
        setDrivers((prev) => prev.filter((d) => d.id !== driverId));
        setExpanded((m) => { const n = { ...m }; delete n[driverId]; return n; });
        setDocsByDriver((m) => { const n = { ...m }; delete n[driverId]; return n; });
        docsLoadedRef.current.delete(driverId);
        setMsg(`${name || driverId}: ${t("adm.drv.suspended")} — ${t("adm.drv.movedTo").replace("{filter}", t("adm.drv.filter.suspended"))}`);
      } else setMsg(`Driver ${driverId}: ${t("adm.drv.suspended")}`);
      load();
    }
    else setMsg(`${t("adm.common.failed")}: ${r.error === "unavailable" ? t("adm.common.unavailable") : r.error}`);
  }

  // Label kelas kendaraan driver (MOBIL: Biasa/XL; MOTOR: standar/
  // Comfort; jenis lain hanya standar) + opsi ubahnya. Opsi hanya
  // ada untuk MOBIL/MOTOR — jenis lain tidak punya kelas lain.
  const categoryLabel = (d) => {
    if (d.vehicle_type === "MOBIL") return d.vehicle_category === "xl" ? t("adm.drv.catCarXl") : t("adm.drv.catCarStandard");
    if (d.vehicle_type === "MOTOR") return d.vehicle_category === "comfort" ? t("adm.drv.catMotorComfort") : t("adm.drv.catMotorStandard");
    return t("adm.drv.catStandard");
  };

  const categoryOptions = (d) => {
    if (d.vehicle_type === "MOBIL") return [
      { value: "standard", label: t("adm.drv.catCarStandard") },
      { value: "xl", label: t("adm.drv.catCarXl") },
    ];
    if (d.vehicle_type === "MOTOR") return [
      { value: "standard", label: t("adm.drv.catMotorStandard") },
      { value: "comfort", label: t("adm.drv.catMotorComfort") },
    ];
    return null;
  };

  async function saveCategory(driverId) {
    const d = drivers.find((x) => x.id === driverId);
    if (!d) return;
    const current = d.vehicle_category ?? "standard";
    const next = catValue[driverId] ?? current;
    if (next === current) {
      setMsg(t("adm.drv.catUnchanged"));
      return;
    }
    setBusy(`${driverId}-category`);
    setMsg("");
    const r = await apiFetch(`/admin/drivers/${driverId}/category`, {
      method: "POST", pin, body: { vehicle_category: next },
    });
    setBusy("");
    if (r.ok) {
      const updated = r.data?.driver;
      if (updated) setDrivers((prev) => prev.map((x) => (x.id === driverId ? { ...x, vehicle_category: updated.vehicle_category } : x)));
      setCatValue((m) => { const n = { ...m }; delete n[driverId]; return n; });
      setMsg(`${d.name || driverId}: ${t("adm.drv.catSaved")}`);
    } else {
      setMsg(`${t("adm.common.failed")}: ${r.error === "unavailable" ? t("adm.common.unavailable") : r.error}`);
    }
  }

  function renderCategoryControl(d) {
    const options = categoryOptions(d);
    if (!options) return null;
    const current = d.vehicle_category ?? "standard";
    const value = catValue[d.id] ?? current;
    return (
      <span style={{ display: "inline-flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        <label style={{ fontSize: "0.9rem" }}>{t("adm.drv.categoryLabel")}</label>
        <select
          value={value}
          onChange={(e) => setCatValue((m) => ({ ...m, [d.id]: e.target.value }))}
          style={{ maxWidth: 220 }}
          disabled={busy === `${d.id}-category`}
        >
          {options.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
        </select>
        <button
          type="button" className="btn"
          disabled={busy === `${d.id}-category` || value === current}
          onClick={() => saveCategory(d.id)}
        >
          {busy === `${d.id}-category` ? t("adm.common.saving") : t("adm.drv.catSave")}
        </button>
      </span>
    );
  }

  // Tabel dokumen driver. Mode readOnly (driver Disetujui): tanpa
  // tombol review dan tanpa kolom aksi — hanya untuk mengecek ulang
  // dokumen yang sudah final.
  function renderDocsTable(d, readOnly) {
    const docsData = docsByDriver[d.id];
    if (!docsData) return <p style={{ fontSize: "0.9rem" }}>{t("adm.drv.docsLoading")}</p>;
    const latest = docsData.latest_by_type || {};
    const allDocs = docsData.documents || [];
    return (
      <>
        <table className="table adm-doc-table">
          <thead><tr><th>{t("adm.drv.thDoc")}</th><th>{t("adm.drv.thStatus")}</th><th>{t("adm.drv.thFile")}</th>{!readOnly && <th>{t("adm.drv.thAction")}</th>}</tr></thead>
          <tbody>
            {DRIVER_DOC_TYPES.map((docType) => {
              const doc = latest[docType.id];
              const isLatest = doc;
              return (
                <tr key={docType.id}>
                  <td>{lang === "en" ? (docType.label_en || docType.label) : docType.label}{docType.optional ? ` ${t("adm.drv.optional")}` : ""}</td>
                  <td>{doc ? <span className={`doc-badge ${doc.status === "APPROVED" ? "doc-approved" : doc.status === "REJECTED" ? "doc-rejected" : doc.status === "EXPIRED" ? "doc-expired" : "doc-pending"}`}>{docStatusLabel(doc.status)}</span> : t("adm.drv.notUploaded")}</td>
                  <td style={{ fontSize: "0.9rem" }}>
                    {doc?.download_url && <a href={doc.download_url} target="_blank" rel="noreferrer">{t("adm.drv.viewFile")}</a>}
                    {doc?.file_url && !doc?.download_url && <a href={doc.file_url} target="_blank" rel="noreferrer">{t("adm.drv.oldFileLink")}</a>}
                    {!doc?.download_url && !doc?.file_url && "—"}
                    {doc?.status === "REJECTED" && doc.rejection_reason && <><br />{t("adm.drv.reason")} {doc.rejection_reason}</>}
                    {doc?.reviewed_at && <><br /><span style={{ color: "#5b6b8c" }}>{t("adm.drv.reviewedAt")} {formatDateTime(doc.reviewed_at, lang)}</span></>}
                    {doc && docRequiresExpiry(docType.id) && <><br /><span style={{ color: "#5b6b8c" }}>{t("adm.drv.expiryLabel")}: {normalizeDocExpiryDate(doc.expires_at) || t("adm.drv.expiryMissing")}</span></>}
                  </td>
                  {!readOnly && (
                    <td>
                      {isLatest && doc.status !== "APPROVED" && (
                        <span className="adm-doc-actions" style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                          {docRequiresExpiry(docType.id) && (
                            <input
                              type="date"
                              aria-label={t("adm.drv.expiryLabel")}
                              min={jakartaToday()}
                              value={expiryValue[`${d.id}:${doc.id}`] ?? normalizeDocExpiryDate(doc.expires_at) ?? ""}
                              onChange={(e) => setExpiryValue((m) => ({ ...m, [`${d.id}:${doc.id}`]: e.target.value }))}
                            />
                          )}
                          <button
                            type="button" className="btn"
                            disabled={busy === `${d.id}:${doc.id}:APPROVED`}
                            onClick={() => review(d.id, doc.id, "APPROVED", docType.id, doc.expires_at)}
                          >
                            {busy === `${d.id}:${doc.id}:APPROVED` ? t("adm.common.saving") : t("adm.drv.approve")}
                          </button>
                          <input
                            type="text"
                            placeholder={t("adm.drv.rejectPlaceholder")}
                            value={rejectReason[`${d.id}:${doc.id}`] || ""}
                            onChange={(e) => setRejectReason((m) => ({ ...m, [`${d.id}:${doc.id}`]: e.target.value }))}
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
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {allDocs.length > Object.keys(latest).length && (
          <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{t("adm.drv.oldVersions").replace("{n}", String(allDocs.length - Object.keys(latest).length))}</p>
        )}
      </>
    );
  }

  return (
    <>
      <h1>{t("adm.drv.title")}</h1>
      <p className="lead">{t("adm.drv.lead")}</p>
      <p className="lead">
        {t("adm.drv.registerNote")}{" "}
        <a href="https://driver.tinulung.web.id/daftar" target="_blank" rel="noreferrer">
          {t("adm.drv.registerLink")}
        </a>
      </p>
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
      <div className="field" style={{ maxWidth: 320 }}>
        <label>{t("adm.drv.searchLabel")}</label>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("adm.drv.searchPh")} />
      </div>
      {msg && <p>{msg}</p>}
      {loading && <p>{t("adm.drv.loading")}</p>}
      {apiDown && <p className="sheet-hint">{t("adm.drv.apiDown")}</p>}
      {!loading && !apiDown && drivers.length === 0 && <p>{t("adm.drv.empty")}</p>}
      {drivers.map((d) => {
        const docsData = docsByDriver[d.id];
        const latest = docsData?.latest_by_type || {};
        const allRequiredApproved = DRIVER_DOC_TYPES.filter((docType) => !docType.optional)
          .every((docType) => latest[docType.id]?.status === "APPROVED");
        // Driver yang sudah disetujui: kartu online sederhana —
        // dokumennya bisa dicek ulang lewat tombol "Lihat dokumen"
        // (read-only, tanpa tombol review).
        if (d.status === "APPROVED") {
          const docsOpen = Boolean(expanded[d.id]);
          return (
            <div className="card" key={d.id} style={{ marginBottom: "1rem" }}>
              <p style={{ margin: 0 }}><strong>{d.name || d.driver_code || "—"}</strong>{d.driver_code ? ` · ${d.driver_code}` : ""} · {maskPhone(d.phone)} · {d.vehicle_brand || ""} {d.vehicle_plate ? `· ${d.vehicle_plate}` : ""} · {categoryLabel(d)} {d.is_online ? (
                <span style={{ background: "#DCFCE7", color: "#15803D", borderRadius: 6, padding: "2px 8px", fontSize: "0.75rem", fontWeight: 700, whiteSpace: "nowrap" }}>● {t("adm.drv.online")}</span>
              ) : (
                <span style={{ background: "#EDF1F8", color: "#5B6B8C", borderRadius: 6, padding: "2px 8px", fontSize: "0.75rem", fontWeight: 700, whiteSpace: "nowrap" }}>○ {t("adm.drv.offline")}</span>
              )}</p>
              <p style={{ fontSize: "0.9rem", margin: "0.25rem 0 0" }}>{t("adm.drv.registered")}: {formatDateTime(d.created_at, lang)} · {t("adm.drv.status")}: {docStatusLabel(d.status || "PENDING")} · {t("adm.drv.rating")}: {d.rating_avg != null ? `${d.rating_avg} (${d.rating_count} ${t("adm.drv.reviews")})` : "—"} · {t("adm.drv.lastOnline")}: {d.last_location_at ? formatDateTime(d.last_location_at, lang) : "—"}</p>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem", alignItems: "center" }}>
                {renderCategoryControl(d)}
                <button type="button" className="btn btn-ghost" aria-expanded={docsOpen} onClick={() => toggleExpand(d.id)}>
                  {docsOpen ? t("adm.drv.hideDocs") : t("adm.drv.viewDocs")}
                </button>
                <button type="button" className="btn btn-ghost" disabled={busy === `${d.id}-suspend`} onClick={() => suspend(d.id, d.name)}>
                  {busy === `${d.id}-suspend` ? t("adm.common.saving") : t("adm.drv.suspendBtn")}
                </button>
              </div>
              {docsOpen && (
                <div style={{ borderTop: "1px solid #edf1f8", marginTop: "0.75rem", paddingTop: "0.75rem" }}>
                  {renderDocsTable(d, true)}
                </div>
              )}
            </div>
          );
        }
        const isOpen = Boolean(expanded[d.id]);
        return (
          <div className="card" key={d.id} style={{ marginBottom: "1rem" }}>
            <div
              role="button" tabIndex={0} aria-expanded={isOpen}
              onClick={() => toggleExpand(d.id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleExpand(d.id); } }}
              style={{ cursor: "pointer", display: "flex", gap: "0.5rem", alignItems: "flex-start" }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0 }}><strong>{d.name || d.driver_code || "—"}</strong>{d.driver_code ? ` · ${d.driver_code}` : ""} · {maskPhone(d.phone)} · {d.vehicle_brand || ""} {d.vehicle_plate ? `· ${d.vehicle_plate}` : ""} · {categoryLabel(d)}</p>
                <p style={{ fontSize: "0.9rem", margin: "0.25rem 0 0" }}>{t("adm.drv.registered")}: {formatDateTime(d.created_at, lang)} · {t("adm.drv.status")}: {docStatusLabel(d.status || "PENDING")} · {t("adm.drv.rating")}: {d.rating_avg != null ? `${d.rating_avg} (${d.rating_count} ${t("adm.drv.reviews")})` : "—"}</p>
              </div>
              <span aria-hidden="true" style={{ fontSize: "1.25rem", lineHeight: 1.2, color: "#5b6b8c", transform: isOpen ? "rotate(90deg)" : "none", transition: "transform 0.15s ease" }}>›</span>
            </div>
            {isOpen && (
              <div style={{ borderTop: "1px solid #edf1f8", marginTop: "0.75rem", paddingTop: "0.75rem" }}>
            {renderDocsTable(d, false)}
            {docsData && !allRequiredApproved && (
              <p style={{ fontSize: "0.9rem", color: "#92400e" }}>{t("adm.drv.notAllApproved")}</p>
            )}
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem", alignItems: "center" }}>
              {renderCategoryControl(d)}
              <button type="button" className="btn btn-ghost" disabled={busy === `${d.id}-suspend`} onClick={() => suspend(d.id, d.name)}>
                {busy === `${d.id}-suspend` ? t("adm.common.saving") : t("adm.drv.suspendBtn")}
              </button>
            </div>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
