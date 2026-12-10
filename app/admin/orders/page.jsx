"use client";
import { useCallback, useEffect, useState } from "react";
import AdminPinGate from "../../components/AdminPinGate";
import { apiFetch, statusLabel, formatDateTime, maskPhone } from "../../lib/tinulung-api";

// Admin — order live + detail. GET /api/tinulung/admin/orders (default
// hanya order live: SEARCHING / ASSIGNED / ARRIVED / IN_TRIP).
// Detail: GET /api/tinulung/orders/[id] (admin melihat fare snapshot
// lengkap; halaman ini hanya menampilkan total + jarak, tanpa rincian
// per-km). Nomor HP tampil termasker; pendapatan driver TIDAK
// ditampilkan (tidak ada field itu di serialisasi).
export default function AdminOrders() {
  return (
    <AdminPinGate>
      {(pin) => <OrdersBody pin={pin} />}
    </AdminPinGate>
  );
}

function OrdersBody({ pin }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/admin/orders", { pin });
    setLoading(false);
    if (r.ok) {
      setOrders(Array.isArray(r.data) ? r.data : r.data?.orders || []);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin]);

  useEffect(() => { load(); }, [load]);

  async function toggleDetail(o) {
    if (openId === o.id) { setOpenId(null); setDetail(null); return; }
    setOpenId(o.id);
    setDetail(o);
    setDetailLoading(true);
    const r = await apiFetch(`/orders/${o.id}`, { pin });
    setDetailLoading(false);
    if (r.ok) setDetail(r.data?.order || r.data || o);
  }

  return (
    <>
      <h1>Order live</h1>
      <p className="lead">Order yang sedang berjalan (mencari driver sampai dalam perjalanan).</p>
      {loading && <p>Memuat order live…</p>}
      {apiDown && <p className="sheet-hint">Order live belum bisa dimuat — layanan admin belum aktif.</p>}
      {!loading && !apiDown && orders.length === 0 && <p>Tidak ada order live saat ini.</p>}
      {orders.map((o) => (
        <div className="card" key={o.id} style={{ marginBottom: "1rem" }}>
          <p><strong>{o.id}</strong> — {statusLabel(o.status)}</p>
          <p>{o.service_type || ""} {o.variant ? `· ${o.variant}` : ""} · {o.pickup_address || ""} → {o.destination_address || ""}</p>
          <p>{formatDateTime(o.created_at)} · Bayar {o.payment_method || "—"}</p>
          <button type="button" className="btn btn-ghost" onClick={() => toggleDetail(o)}>
            {openId === o.id ? "Tutup detail" : "Lihat detail"}
          </button>
          {openId === o.id && detail && (
            <div style={{ marginTop: "1rem", borderTop: "1px solid var(--line)", paddingTop: "1rem" }}>
              {detailLoading && <p>Memuat detail…</p>}
              <p>Penumpang: {detail.customer_name || "—"} · {maskPhone(detail.customer_phone)}</p>
              <p>Driver: {detail.driver_id ? `sudah ditugaskan (ID ${detail.driver_id})` : "Belum ada driver"}</p>
              <p>Jemput: {detail.pickup_address || "—"}</p>
              <p>Tujuan: {detail.destination_address || "—"}</p>
              <p>Jarak: {detail.distance_km != null ? `${detail.distance_km} km` : "—"}{detail.duration_min != null ? ` · ±${detail.duration_min} menit` : ""}</p>
              <p>Total: {detail.total_fare != null ? `Rp${Number(detail.total_fare).toLocaleString("id-ID")}` : "—"}</p>
              <p>Versi: {detail.version ?? "—"} · Dibuat: {formatDateTime(detail.created_at)} · Diubah: {formatDateTime(detail.updated_at)}</p>
            </div>
          )}
        </div>
      ))}
    </>
  );
}
