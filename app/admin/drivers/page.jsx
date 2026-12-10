"use client";
import { useCallback, useEffect, useState } from "react";
import AdminPinGate from "../../components/AdminPinGate";
import { apiFetch, formatDateTime, maskPhone, DRIVER_DOC_TYPES } from "../../lib/tinulung-api";

// Admin — verifikasi driver: daftar pending + approve/reject/suspend.
// API: GET /admin/drivers?status=PENDING — tiap baris membawa docs_summary
// (map doc_type -> status). Approve/reject/suspend adalah PER DRIVER:
// POST /admin/drivers/[id]/approve | /reject | /suspend.
// (Tugas awal menyebut approve per dokumen — API yang dibangun hanya
// menyediakan aksi per driver; status tiap dokumen tetap tampil di sini
// dari docs_summary supaya admin memeriksa dokumen sebelum menyetujui.)
export default function AdminDrivers() {
  return (
    <AdminPinGate>
      {(pin) => <DriversBody pin={pin} />}
    </AdminPinGate>
  );
}

function DriversBody({ pin }) {
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/admin/drivers?status=PENDING", { pin });
    setLoading(false);
    if (r.ok) {
      setDrivers(Array.isArray(r.data) ? r.data : r.data?.drivers || []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin]);

  useEffect(() => { load(); }, [load]);

  async function act(driverId, action, label) {
    setBusy(`${driverId}-${action}`);
    setMsg("");
    const r = await apiFetch(`/admin/drivers/${driverId}/${action}`, { method: "POST", pin, body: {} });
    setBusy("");
    if (r.ok) { setMsg(`Driver ${driverId}: ${label}.`); load(); }
    else setMsg(`Gagal: ${r.error === "unavailable" ? "layanan admin belum aktif." : r.error}`);
  }

  return (
    <>
      <h1>Verifikasi driver</h1>
      <p className="lead">Driver yang menunggu verifikasi. Periksa status tiap dokumen di bawah, lalu setujui / tolak / tangguhkan drivernya.</p>
      {msg && <p>{msg}</p>}
      {loading && <p>Memuat daftar driver…</p>}
      {apiDown && <p className="sheet-hint">Daftar driver belum bisa dimuat — layanan admin belum aktif.</p>}
      {!loading && !apiDown && drivers.length === 0 && <p>Tidak ada driver yang menunggu verifikasi.</p>}
      {drivers.map((d) => {
        const summary = d.docs_summary || {};
        const allRequiredApproved = DRIVER_DOC_TYPES.filter((t) => !t.optional)
          .every((t) => summary[t.id] === "APPROVED");
        return (
          <div className="card" key={d.id} style={{ marginBottom: "1rem" }}>
            <p><strong>{d.name || d.id}</strong> · {maskPhone(d.phone)} · {d.vehicle_brand || ""} {d.vehicle_plate ? `· ${d.vehicle_plate}` : ""}</p>
            <p style={{ fontSize: "0.9rem" }}>Terdaftar: {formatDateTime(d.created_at)} · Status: {d.status || "PENDING"} · Rating: {d.rating_avg != null ? `${d.rating_avg} (${d.rating_count} ulasan)` : "—"}</p>
            <table className="table">
              <thead><tr><th>Dokumen</th><th>Status</th></tr></thead>
              <tbody>
                {DRIVER_DOC_TYPES.map((t) => (
                  <tr key={t.id}>
                    <td>{t.label}{t.optional ? " (opsional)" : ""}</td>
                    <td>{summary[t.id] ? <span className={`doc-badge ${summary[t.id] === "APPROVED" ? "doc-approved" : summary[t.id] === "REJECTED" ? "doc-rejected" : summary[t.id] === "EXPIRED" ? "doc-expired" : "doc-pending"}`}>{summary[t.id]}</span> : "Belum diunggah"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!allRequiredApproved && (
              <p style={{ fontSize: "0.9rem", color: "#92400e" }}>Belum semua dokumen wajib APPROVED — driver belum bisa menerima order (dispatch mensyaratkan keempat dokumen wajib disetujui).</p>
            )}
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
              <button type="button" className="btn" disabled={busy === `${d.id}-approve`} onClick={() => act(d.id, "approve", "disetujui")}>
                {busy === `${d.id}-approve` ? "Menyimpan…" : "Setujui driver"}
              </button>
              <button type="button" className="btn btn-ghost" disabled={busy === `${d.id}-reject`} onClick={() => { if (confirm(`Tolak pendaftaran driver ${d.name || d.id}?`)) act(d.id, "reject", "ditolak"); }}>
                Tolak
              </button>
              <button type="button" className="btn btn-ghost" disabled={busy === `${d.id}-suspend`} onClick={() => { if (confirm(`Tangguhkan (suspend) driver ${d.name || d.id}? Driver tidak bisa menerima order sampai diaktifkan lagi.`)) act(d.id, "suspend", "ditangguhkan"); }}>
                Tangguhkan
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
