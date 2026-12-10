"use client";
import { useCallback, useEffect, useState } from "react";
import AdminPinGate from "../../components/AdminPinGate";
import { apiFetch, formatDateTime, maskPhone, DRIVER_DOC_TYPES } from "../../lib/tinulung-api";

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
const DOC_STATUS_LABEL = {
  PENDING: "Menunggu verifikasi",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  EXPIRED: "Kedaluwarsa",
};

export default function AdminDrivers() {
  return (
    <AdminPinGate>
      {(pin) => <DriversBody pin={pin} />}
    </AdminPinGate>
  );
}

function DriversBody({ pin }) {
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [drivers, setDrivers] = useState([]);
  const [docsByDriver, setDocsByDriver] = useState({});
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [busy, setBusy] = useState("");
  const [rejectReason, setRejectReason] = useState({});
  const [msg, setMsg] = useState("");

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
      setMsg("Alasan penolakan wajib diisi (min. 3 karakter) — driver membacanya untuk memperbaiki dokumen.");
      return;
    }
    setBusy(key);
    setMsg("");
    const r = await apiFetch(`/admin/drivers/${driverId}/documents/${docId}/review`, {
      method: "POST", pin, body: { status, reason: status === "REJECTED" ? reason : undefined },
    });
    setBusy("");
    if (r.ok) {
      setMsg(`Dokumen ${docId.slice(0, 8)}…: ${DOC_STATUS_LABEL[status]}. ${r.data?.note || ""}`);
      setRejectReason((m) => ({ ...m, [`${driverId}:${docId}`]: "" }));
      load();
    } else {
      setMsg(`Gagal: ${r.error === "unavailable" ? "layanan admin belum aktif." : r.error}`);
    }
  }

  async function suspend(driverId, name) {
    if (!confirm(`Tangguhkan (suspend) driver ${name || driverId}? Driver tidak bisa menerima order sampai diaktifkan lagi.`)) return;
    setBusy(`${driverId}-suspend`);
    setMsg("");
    const r = await apiFetch(`/admin/drivers/${driverId}/suspend`, { method: "POST", pin, body: {} });
    setBusy("");
    if (r.ok) { setMsg(`Driver ${driverId}: ditangguhkan.`); load(); }
    else setMsg(`Gagal: ${r.error === "unavailable" ? "layanan admin belum aktif." : r.error}`);
  }

  return (
    <>
      <h1>Verifikasi driver</h1>
      <p className="lead">Periksa dan setujui / tolak tiap dokumen. Status driver mengikuti dokumennya: semua 4 dokumen wajib disetujui → driver APPROVED; ada yang ditolak → driver REJECTED sampai mengunggah ulang.</p>
      <div className="field" style={{ maxWidth: 320 }}>
        <label>Filter status driver</label>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="PENDING">Menunggu verifikasi</option>
          <option value="APPROVED">Disetujui</option>
          <option value="REJECTED">Ditolak</option>
          <option value="SUSPENDED">Ditangguhkan</option>
          <option value="ALL">Semua</option>
        </select>
      </div>
      {msg && <p>{msg}</p>}
      {loading && <p>Memuat daftar driver…</p>}
      {apiDown && <p className="sheet-hint">Daftar driver belum bisa dimuat — layanan admin belum aktif.</p>}
      {!loading && !apiDown && drivers.length === 0 && <p>Tidak ada driver dengan status ini.</p>}
      {drivers.map((d) => {
        const docsData = docsByDriver[d.id];
        const latest = docsData?.latest_by_type || {};
        const allDocs = docsData?.documents || [];
        const allRequiredApproved = DRIVER_DOC_TYPES.filter((t) => !t.optional)
          .every((t) => latest[t.id]?.status === "APPROVED");
        return (
          <div className="card" key={d.id} style={{ marginBottom: "1rem" }}>
            <p><strong>{d.name || d.id}</strong> · {maskPhone(d.phone)} · {d.vehicle_brand || ""} {d.vehicle_plate ? `· ${d.vehicle_plate}` : ""}</p>
            <p style={{ fontSize: "0.9rem" }}>Terdaftar: {formatDateTime(d.created_at)} · Status: {d.status || "PENDING"} · Rating: {d.rating_avg != null ? `${d.rating_avg} (${d.rating_count} ulasan)` : "—"}</p>
            {!docsData && <p style={{ fontSize: "0.9rem" }}>Memuat dokumen…</p>}
            {docsData && (
              <>
                <table className="table">
                  <thead><tr><th>Dokumen</th><th>Status</th><th>File / alasan</th><th>Aksi</th></tr></thead>
                  <tbody>
                    {DRIVER_DOC_TYPES.map((t) => {
                      const doc = latest[t.id];
                      const isLatest = doc;
                      return (
                        <tr key={t.id}>
                          <td>{t.label}{t.optional ? " (opsional)" : ""}</td>
                          <td>{doc ? <span className={`doc-badge ${doc.status === "APPROVED" ? "doc-approved" : doc.status === "REJECTED" ? "doc-rejected" : doc.status === "EXPIRED" ? "doc-expired" : "doc-pending"}`}>{DOC_STATUS_LABEL[doc.status] || doc.status}</span> : "Belum diunggah"}</td>
                          <td style={{ fontSize: "0.9rem" }}>
                            {doc?.download_url && <a href={doc.download_url} target="_blank" rel="noreferrer">Lihat file{doc.file_name ? ` (${doc.file_name})` : ""}</a>}
                            {doc?.file_url && !doc?.download_url && <a href={doc.file_url} target="_blank" rel="noreferrer">Tautan file (lama)</a>}
                            {!doc?.download_url && !doc?.file_url && "—"}
                            {doc?.status === "REJECTED" && doc.rejection_reason && <><br />Alasan: {doc.rejection_reason}</>}
                            {doc?.reviewed_at && <><br /><span style={{ color: "#5b6b8c" }}>Direview {formatDateTime(doc.reviewed_at)}</span></>}
                          </td>
                          <td>
                            {isLatest && doc.status !== "APPROVED" && (
                              <span style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                                <button
                                  type="button" className="btn"
                                  disabled={busy === `${d.id}:${doc.id}:APPROVED`}
                                  onClick={() => review(d.id, doc.id, "APPROVED")}
                                >
                                  {busy === `${d.id}:${doc.id}:APPROVED` ? "Menyimpan…" : "Setujui"}
                                </button>
                                <input
                                  type="text"
                                  placeholder="Alasan penolakan…"
                                  value={rejectReason[`${d.id}:${doc.id}`] || ""}
                                  onChange={(e) => setRejectReason((m) => ({ ...m, [`${d.id}:${doc.id}`]: e.target.value }))}
                                  style={{ maxWidth: 200 }}
                                />
                                <button
                                  type="button" className="btn btn-ghost"
                                  disabled={busy === `${d.id}:${doc.id}:REJECTED`}
                                  onClick={() => review(d.id, doc.id, "REJECTED")}
                                >
                                  {busy === `${d.id}:${doc.id}:REJECTED` ? "Menyimpan…" : "Tolak"}
                                </button>
                                <button
                                  type="button" className="btn btn-ghost"
                                  disabled={busy === `${d.id}:${doc.id}:EXPIRED`}
                                  onClick={() => review(d.id, doc.id, "EXPIRED")}
                                >
                                  Kedaluwarsa
                                </button>
                              </span>
                            )}
                            {isLatest && doc.status === "APPROVED" && <span style={{ fontSize: "0.9rem", color: "#0a7d3b" }}>Disetujui</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {allDocs.length > Object.keys(latest).length && (
                  <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{allDocs.length - Object.keys(latest).length} versi lama dokumen tersimpan sebagai riwayat (upload ulang menimpa status terbaru).</p>
                )}
              </>
            )}
            {!allRequiredApproved && (
              <p style={{ fontSize: "0.9rem", color: "#92400e" }}>Belum semua dokumen wajib APPROVED — driver belum bisa menerima order (dispatch mensyaratkan keempat dokumen wajib disetujui).</p>
            )}
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
              <button type="button" className="btn btn-ghost" disabled={busy === `${d.id}-suspend`} onClick={() => suspend(d.id, d.name)}>
                {busy === `${d.id}-suspend` ? "Menyimpan…" : "Tangguhkan driver"}
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
