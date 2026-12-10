"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { rupiah } from "../../lib/fares";
import { getSession, getOrders, writeJSON, getBalance, setBalance, addMutation } from "../../lib/dashboard";
import {
  apiFetch, normalizeStatus, statusLabel, isTripActive,
  formatDateTime, customerHeaders,
} from "../../lib/tinulung-api";
import DriverTracker from "../../components/DriverTracker";
import OrderChat from "../../components/OrderChat";
import OrderRating from "../../components/OrderRating";
import SosButton from "../../components/SosButton";
import SearchingCountdown from "../../components/SearchingCountdown";
import { useLeaveGuard } from "../../lib/leave-guard";

// Riwayat pesanan dashboard: GET /api/tinulung/rides/history (header
// x-tinulung-user) bila tersedia, fallback ke data lokal lama
// (localStorage). Detail trip: peta rute + chat + SOS saat trip aktif;
// rating saat COMPLETED dan belum dirating.
// CATATAN API: detail order tidak menyertakan nama/nomor HP driver —
// yang tampil hanya "Driver sudah ditugaskan". Nomor HP pelanggan di
// respons server sudah termasker.
// Batalkan: POST /api/tinulung/orders/[id]/cancel (refund Saldo penuh
// bila sudah dibayar Saldo; untuk pesanan lokal tetap logika lokal lama).
function normalizeOrder(o, source) {
  return {
    id: o.id,
    source,
    name: o.service_type || o.name || "",
    variant: o.variant || "",
    status: normalizeStatus(o.status),
    rawStatus: o.status,
    jemput: o.pickup_address || o.jemput || "",
    tujuan: o.destination_address || o.tujuan || "",
    jemputLat: o.pickup_lat ?? o.jemputLat ?? null,
    jemputLon: o.pickup_lng ?? o.pickup_lon ?? o.jemputLon ?? null,
    tujuanLat: o.destination_lat ?? o.tujuanLat ?? null,
    tujuanLon: o.destination_lng ?? o.destination_lon ?? o.tujuanLon ?? null,
    km: o.distance_km ?? o.km ?? null,
    total: o.total_fare ?? o.total ?? o.fare?.total ?? null,
    pay: o.payment_method || o.pay || "",
    catatan: o.note || o.catatan || "",
    at: o.created_at || o.at || null,
    // Order guest + terjadwal (012): nama/HP penumpang + waktu jemput.
    guestName: o.guest_name ?? null,
    guestPhone: o.guest_phone ?? null,
    scheduledAt: o.scheduled_at ?? null,
    driverAssigned: Boolean(o.driver_id),
    driverName: o.driver_name || null,
    driverVehicleBrand: o.driver_vehicle_brand || null,
    driverVehiclePlate: o.driver_vehicle_plate || null,
    version: o.version ?? null,
  };
}

export default function DashboardPesanan() {
  const router = useRouter();
  const [orders, setOrders] = useState([]);
  const [fromApi, setFromApi] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [openId, setOpenId] = useState(null);
  const [ratedIds, setRatedIds] = useState(new Set());

  // Pengaman keluar halaman saat detail order yang dibuka masih
  // SEARCHING (masih dicarikan driver) — pola Ayo-Jek: jangan sampai
  // pelanggan pergi tanpa sadar saat pemesanan berjalan.
  const openOrder = orders.find((o) => o.id === openId) || null;
  useLeaveGuard(
    Boolean(openOrder && openOrder.status === "SEARCHING"),
    "Pesananmu masih dicarikan driver — yakin mau meninggalkan halaman ini? Pesanan tidak batal, tapi kamu tidak melihat perkembangannya.",
  );

  useEffect(() => {
    if (!getSession()) { router.replace("/dashboard/masuk"); return; }
    let cancelled = false;
    apiFetch("/rides/history", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setLoading(false);
      if (r.ok) {
        const list = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
        setOrders(list.map((o) => normalizeOrder(o, "api")));
        setFromApi(true);
        return;
      }
      // Fallback: data lokal lama.
      setOrders(getOrders().map((o) => normalizeOrder(o, "local")));
      setFromApi(false);
    });
    return () => { cancelled = true; };
  }, [router]);

  // Saat detail order COMPLETED dibuka, cek apakah sudah dirating
  // (GET /ratings?order_id=) supaya form tidak muncul dua kali.
  async function checkRated(o) {
    if (o.source !== "api" || o.status !== "COMPLETED" || ratedIds.has(o.id)) return;
    const r = await apiFetch(`/ratings?order_id=${encodeURIComponent(o.id)}`, { headers: customerHeaders() });
    if (r.ok) {
      const list = r.data?.ratings || [];
      if (list.some((x) => (x.reviewer_role || "").toUpperCase() === "CUSTOMER")) {
        setRatedIds((s) => new Set(s).add(o.id));
      }
    }
  }

  function toggleOpen(o) {
    const next = openId === o.id ? null : o.id;
    setOpenId(next);
    if (next) checkRated(o);
  }

  async function cancel(o) {
    if (o.source === "api") {
      const r = await apiFetch(`/orders/${o.id}/cancel`, {
        method: "POST",
        headers: customerHeaders(),
        body: {},
      });
      if (r.ok) {
        setMsg(r.data?.refund_note || "Pesanan dibatalkan.");
        setOrders((list) => list.map((x) => (x.id === o.id ? { ...x, status: "CANCELLED" } : x)));
      } else {
        setMsg(r.error === "unavailable"
          ? "Pembatalan belum bisa diproses — layanan order belum aktif."
          : `Pembatalan gagal: ${r.error}`);
      }
      return;
    }
    // Pesanan lokal: logika lama (refund Saldo ke dompet perangkat).
    const list = getOrders();
    const orig = list.find((x) => x.id === o.id);
    if (!orig || orig.status !== "Menunggu driver") return;
    if (orig.pay === "Saldo") {
      setBalance(getBalance() + orig.total);
      addMutation({ kind: "refund", label: `Refund ${orig.name} · ${orig.variant}`, amount: orig.total, pay: "Saldo" });
    }
    const next = list.map((x) => (x.id === o.id ? { ...x, status: "Dibatalkan" } : x));
    writeJSON("tinulung-orders", next);
    setOrders(next.map((x) => normalizeOrder(x, "local")));
    setMsg(orig.pay === "Saldo" ? `Pesanan dibatalkan. ${rupiah(orig.total)} kembali ke saldo kamu.` : "Pesanan dibatalkan.");
  }

  function markRated(id) {
    setRatedIds((s) => new Set(s).add(id));
  }

  return (
    <>
      <h1>Pesanan</h1>
      <p className="lead">Riwayat pesananmu di Tinulung.</p>
      {msg && <p>{msg}</p>}
      {loading && <p>Memuat riwayat pesanan…</p>}
      {!loading && orders.length === 0 && <p>Belum ada pesanan. Pesan lewat tab Pesan.</p>}
      {!loading && orders.length > 0 && !fromApi && (
        <p className="sheet-hint">Riwayat dari perangkat ini — riwayat server belum bisa dibaca.</p>
      )}
      {orders.map((o) => {
        const open = openId === o.id;
        const active = isTripActive(o.status);
        const completed = o.status === "COMPLETED";
        const isRated = ratedIds.has(o.id);
        const showRating = completed && !isRated;
        const cancellable = o.status === "SCHEDULED" || o.status === "SEARCHING" || o.status === "ASSIGNED" || o.status === "ARRIVED" || o.rawStatus === "Menunggu driver";
        const pickup = o.jemputLat != null && o.jemputLon != null ? { lat: o.jemputLat, lon: o.jemputLon, label: o.jemput } : null;
        const dest = o.tujuanLat != null && o.tujuanLon != null ? { lat: o.tujuanLat, lon: o.tujuanLon, label: o.tujuan } : null;
        return (
          <div className="card" key={o.id} style={{ marginBottom: "1rem" }}>
            <p><strong>{o.name} · {o.variant}</strong> — {statusLabel(o.status)}</p>
            <p>{o.jemput} → {o.tujuan}</p>
            <p>
              {o.km != null ? `Jarak ${String(o.km).replace(".", ",")} km · ` : ""}
              Total {o.total != null ? rupiah(o.total) : "—"} · Bayar {o.pay || "—"}
            </p>
            {o.catatan && <p>Catatan: {o.catatan}</p>}
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button type="button" className="btn btn-ghost" onClick={() => toggleOpen(o)}>
                {open ? "Tutup detail" : "Lihat detail"}
              </button>
              {cancellable && (
                <button className="btn btn-ghost" onClick={() => cancel(o)}>Batalkan pesanan</button>
              )}
            </div>
            {open && (
              <div style={{ marginTop: "1rem", borderTop: "1px solid var(--line)", paddingTop: "1rem" }}>
                <p style={{ fontSize: "0.9rem" }}>Dipesan: {formatDateTime(o.at)}</p>
                {o.status === "SCHEDULED" && o.scheduledAt && (
                  <p style={{ fontSize: "0.9rem" }}>Dijadwalkan berangkat: {formatDateTime(o.scheduledAt)}</p>
                )}
                {o.guestName && (
                  <p style={{ fontSize: "0.9rem" }}>Untuk: {o.guestName}{o.guestPhone ? ` · ${o.guestPhone}` : ""}</p>
                )}
                {o.status === "SEARCHING" && <SearchingCountdown createdAt={o.at} />}
                {o.driverAssigned && (
                  <p>
                    Driver:{" "}
                    {o.driverName || o.driverVehiclePlate
                      ? `${o.driverName || "Driver"}${o.driverVehicleBrand ? ` · ${o.driverVehicleBrand}` : ""}${o.driverVehiclePlate ? ` · Plat ${o.driverVehiclePlate}` : ""}`
                      : "sudah ditugaskan."}
                  </p>
                )}
                {active && (
                  <>
                    <DriverTracker orderId={o.source === "api" ? o.id : null} pickup={pickup} dest={dest} />
                    <div style={{ marginTop: "1rem" }}>
                      <OrderChat orderId={o.source === "api" ? o.id : null} role="customer" />
                    </div>
                    <div style={{ marginTop: "1rem" }}>
                      <SosButton orderId={o.source === "api" ? o.id : null} role="customer" />
                    </div>
                  </>
                )}
                {!active && o.source === "local" && o.rawStatus === "Menunggu driver" && (
                  <p className="sheet-hint">Menunggu driver — pelacakan langsung aktif setelah pesanan tersambung ke server.</p>
                )}
                {showRating && (
                  <OrderRating orderId={o.id} onRated={() => markRated(o.id)} />
                )}
                {completed && isRated && (
                  <p style={{ marginTop: "0.75rem" }}>Kamu sudah memberi penilaian untuk perjalanan ini.</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
