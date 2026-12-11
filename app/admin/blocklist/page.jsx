"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { apiFetch, formatDateTime } from "../../lib/tinulung-api";

// Admin — daftar blokir anti fake-order (migrasi 044). Akun pelaku
// diblokir otomatis saat driver melaporkan; di sini admin bisa
// membuka blokir (wajib alasan) untuk koreksi laporan keliru.
// Label lokal id (pola admin/customer-reports).
const REASON_LABEL = {
  UNREACHABLE: "Pelanggan tidak bisa dihubungi",
  ADDRESS_NOT_FOUND: "Alamat tidak ada / palsu",
  REFUSED_PAY: "Menolak membayar",
  OTHER: "Lainnya",
};

export default function AdminBlocklist() {
  return (
    <AdminShell>
      {(pin) => <BlocklistBody pin={pin} />}
    </AdminShell>
  );
}

function BlocklistBody({ pin }) {
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [reasons, setReasons] = useState({});

  const load = useCallback(async () => {
    const r = await apiFetch("/admin/blocklist", { pin });
    if (r.ok) setRows(Array.isArray(r.data?.blocklist) ? r.data.blocklist : []);
    else {
      setRows(null);
      setMsg(String(r.error || "Gagal memuat daftar blokir."));
    }
  }, [pin]);

  useEffect(() => { load(); }, [load]);

  async function unblock(row) {
    const reason = String(reasons[row.id] || "").trim();
    if (reason.length < 3) {
      setMsg("Alasan membuka blokir wajib diisi (min. 3 karakter).");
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
      setMsg("Blokir dibuka. Akun pelanggan dipulihkan.");
      load();
    } else {
      setMsg(String(r.error || "Gagal membuka blokir."));
    }
  }

  return (
    <div>
      <h1>Daftar Blokir (Order Palsu)</h1>
      <p>
        Akun di bawah diblokir otomatis dari laporan driver. Perangkat dan
        fingerprint-nya tidak bisa daftar ulang; IP hanya dicatat.
      </p>
      {msg && <p role="status">{msg}</p>}
      {rows === null ? (
        <p>Memuat…</p>
      ) : rows.length === 0 ? (
        <p>Belum ada akun terblokir.</p>
      ) : (
        rows.map((row) => (
          <article key={row.id} style={{ border: "1px solid #d7e0f2", borderRadius: 16, padding: 14, margin: "10px 0" }}>
            <p><strong>{row.customer_name || "Pelanggan"}</strong> · {row.active ? "TERBLOKIR" : "Blokir dibuka"}</p>
            <p>{row.customer_email || ""} {row.customer_phone || ""}</p>
            <p>
              Dilaporkan {row.driver_name ? `driver ${row.driver_name}` : "driver"}
              {row.reported_at ? ` · ${formatDateTime(row.reported_at)}` : ""}
              {row.reason ? ` · ${REASON_LABEL[row.reason] || row.reason}` : ""}
            </p>
            {row.note && <p>Catatan: {row.note}</p>}
            {row.order_id && <p>Order: {row.order_id}</p>}
            <p style={{ wordBreak: "break-all", fontSize: 13 }}>
              Device: {row.device_id || "—"} · Fingerprint: {row.fingerprint || "—"} · IP: {row.ip_address || "—"}
            </p>
            {row.active ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  style={{ flex: 1, minWidth: 200, padding: 10, borderRadius: 12, border: "1.5px solid #d7e0f2", fontSize: 16 }}
                  placeholder="Alasan membuka blokir (wajib)"
                  value={reasons[row.id] || ""}
                  onChange={(e) => setReasons((s) => ({ ...s, [row.id]: e.target.value }))}
                />
                <button
                  type="button"
                  disabled={busyId === row.id}
                  onClick={() => unblock(row)}
                  style={{ padding: "10px 18px", borderRadius: 999, border: "none", background: "linear-gradient(120deg,#274ba7,#1b9bff)", color: "#fff", fontWeight: 800 }}
                >
                  Buka blokir
                </button>
              </div>
            ) : (
              <p>Dibuka {row.unblocked_at ? formatDateTime(row.unblocked_at) : ""} — {row.unblock_reason || ""}</p>
            )}
          </article>
        ))
      )}
    </div>
  );
}
