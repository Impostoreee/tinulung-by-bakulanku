"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, getDriverSession, setDriverSession, DRIVER_DOC_TYPES, driverHeaders, formatDateTime } from "../../lib/tinulung-api";

// Dokumen driver: 5 jenis (KTP, SIM, STNK, FOTO_KENDARAAN wajib;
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
const STATUS_LABEL = {
  PENDING: "Menunggu verifikasi",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  EXPIRED: "Kedaluwarsa",
};

export default function DriverDokumen() {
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
      setMsg("Pilih dulu file dokumennya.");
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
      setMsg("Pengiriman belum bisa dilakukan — layanan dokumen belum aktif. Coba lagi nanti.");
      return;
    }
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    setSending(null);
    if (res.ok && raw?.ok) {
      setMsg(`${typeId}: file tersimpan — status Menunggu verifikasi (admin yang menyetujui).`);
      setFiles((m) => ({ ...m, [typeId]: null }));
      loadStatus(driver.id);
    } else if (res.status === 401) {
      setMsg("Sesi berakhir — masuk lagi sebagai driver, lalu coba lagi.");
    } else {
      setMsg(`Pengiriman gagal: ${raw?.error || `HTTP ${res.status}`}`);
    }
  }

  if (!driver) {
    return (
      <>
        <h1>Dokumen driver</h1>
        <p className="lead">Masukkan ID driver kamu untuk melihat dan mengunggah dokumen.</p>
        <form onSubmit={saveDriverId} className="card" style={{ maxWidth: 480 }}>
          <div className="field"><label>ID driver</label><input value={driverIdInput} onChange={(e) => setDriverIdInput(e.target.value)} placeholder="ID dari pendaftaran" /></div>
          <button className="btn" type="submit">Lanjut</button>
        </form>
        <p>Belum daftar? <Link href="/driver/daftar">Daftar jadi driver</Link></p>
      </>
    );
  }

  return (
    <>
      <h1>Dokumen driver</h1>
      <p className="lead">Unggah dokumenmu untuk verifikasi admin. SKCK bersifat opsional.</p>
      {driverStatus && <p>Status pendaftaranmu: <strong>{driverStatus}</strong>{driverStatus === "APPROVED" ? " — kamu bisa menerima order." : driverStatus === "REJECTED" ? " — ada dokumen yang ditolak, perbaiki di bawah." : " — menunggu semua dokumen wajib disetujui admin."}</p>}
      {!loaded && <p>Memuat status dokumen…</p>}
      {msg && <p>{msg}</p>}
      <div className="grid grid-2">
        {DRIVER_DOC_TYPES.map((t) => {
          const file = files[t.id];
          const doc = latest[t.id];
          const status = doc?.status;
          return (
            <div className="card" key={t.id}>
              <h3>{t.label} {t.optional && <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>Opsional</span>}</h3>
              <p>{t.note}</p>
              {status ? (
                <p>
                  <span className={`doc-badge ${status === "APPROVED" ? "doc-approved" : status === "REJECTED" ? "doc-rejected" : status === "EXPIRED" ? "doc-expired" : "doc-pending"}`}>{STATUS_LABEL[status] || status}</span>
                  {" "}
                  <span style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{formatDateTime(doc.created_at)}{doc.file_name ? ` · ${doc.file_name}` : ""}</span>
                </p>
              ) : (
                <p style={{ fontSize: "0.9rem" }}>Belum diunggah.</p>
              )}
              {status === "REJECTED" && doc.rejection_reason && (
                <p style={{ fontSize: "0.9rem", color: "#c0392b" }}>Alasan ditolak: {doc.rejection_reason}</p>
              )}
              {status === "EXPIRED" && (
                <p style={{ fontSize: "0.9rem", color: "#92400e" }}>Dokumen kedaluwarsa — unggah yang baru.</p>
              )}
              {doc?.download_url && (
                <p><a href={doc.download_url} target="_blank" rel="noreferrer">Lihat file yang tersimpan →</a></p>
              )}
              <div className="field">
                <label>{status ? "Unggah ulang file (foto/scan, JPG/PNG/PDF, maks 5 MB)" : "Pilih file (foto/scan, JPG/PNG/PDF, maks 5 MB)"}</label>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setFiles((m) => ({ ...m, [t.id]: f }));
                  }}
                />
                {file && <small style={{ color: "#5b6b8c" }}>Dipilih: {file.name} ({Math.round(file.size / 1024)} KB) — file dikirim langsung ke server saat tombol di bawah ditekan.</small>}
              </div>
              <button
                type="button"
                className="btn"
                disabled={sending === t.id || !file}
                onClick={() => submit(t.id)}
              >
                {sending === t.id ? "Mengunggah…" : status ? "Unggah ulang" : "Unggah dokumen"}
              </button>
            </div>
          );
        })}
      </div>
      <p><Link href="/driver/dashboard">Ke dashboard driver →</Link></p>
    </>
  );
}
