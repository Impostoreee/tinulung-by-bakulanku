"use client";
import { useCallback, useEffect, useState } from "react";
import AdminPinGate from "../../components/AdminPinGate";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";

// Admin — daftar SOS + resolve. GET /api/tinulung/admin/sos,
// POST /api/tinulung/admin/sos/[id]/resolve { note? }.
// Nomor HP tampil termasker; tautan peta OSM dibuka dari koordinat.
export default function AdminSos() {
  return (
    <AdminPinGate>
      {(pin) => <SosBody pin={pin} />}
    </AdminPinGate>
  );
}

function SosBody({ pin }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/admin/sos", { pin });
    setLoading(false);
    if (r.ok) {
      setItems(Array.isArray(r.data) ? r.data : r.data?.sos_alerts || []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin]);

  useEffect(() => { load(); }, [load]);

  async function resolve(id) {
    setBusy(id);
    const r = await apiFetch(`/admin/sos/${id}/resolve`, { method: "POST", pin, body: {} });
    setBusy(null);
    if (r.ok) { setMsg(`SOS ${id} ditandai selesai.`); load(); }
    else setMsg(`Gagal: ${r.error === "unavailable" ? "layanan admin belum aktif." : r.error}`);
  }

  return (
    <>
      <h1>Sinyal darurat (SOS)</h1>
      <p className="lead">Sinyal darurat dari penumpang/driver. Tangani yang terbuka dulu, lalu tandai selesai.</p>
      {msg && <p>{msg}</p>}
      {loading && <p>Memuat daftar SOS…</p>}
      {apiDown && <p className="sheet-hint">Daftar SOS belum bisa dimuat — layanan admin belum aktif.</p>}
      {!loading && !apiDown && items.length === 0 && <p>Tidak ada sinyal darurat.</p>}
      {items.map((s) => {
        const open = (s.status || "OPEN").toUpperCase() === "OPEN";
        const lat = s.lat ?? s.latitude;
        const lon = s.lng ?? s.lon ?? s.longitude;
        return (
          <div className="card" key={s.id} style={{ marginBottom: "1rem", borderColor: open ? "#e11d48" : undefined }}>
            <p><strong>SOS {s.id}</strong> — {open ? "TERBUKA" : s.status}</p>
            <p>Order: {s.order_id || "—"} · {formatDateTime(s.created_at)}</p>
            <p>Pelapor: {s.user_role === "DRIVER" ? "Driver" : "Penumpang"} · {s.user_id || "—"}</p>
            <p>Lokasi: {lat != null && lon != null ? (
              <a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`} target="_blank" rel="noreferrer">
                {Number(lat).toFixed(5)}, {Number(lon).toFixed(5)} (buka di OpenStreetMap)
              </a>
            ) : "Tidak ada koordinat"}</p>
            {s.note ? <p>Catatan: {s.note}</p> : null}
            {open && (
              <button type="button" className="btn" disabled={busy === s.id} onClick={() => resolve(s.id)}>
                {busy === s.id ? "Menyimpan…" : "Tandai selesai (resolve)"}
              </button>
            )}
            {!open && s.resolved_at ? <p style={{ fontSize: "0.9rem" }}>Diselesaikan: {formatDateTime(s.resolved_at)}</p> : null}
          </div>
        );
      })}
    </>
  );
}
