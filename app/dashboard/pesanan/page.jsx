"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { rupiah } from "../../lib/fares";
import { getSession, getOrders, writeJSON, getBalance, setBalance, addMutation } from "../../lib/dashboard";

// Riwayat pesanan dashboard: batalkan pesanan yang masih menunggu driver.
// Bila dibayar dengan Saldo, refund penuh kembali ke dompet.
export default function DashboardPesanan() {
  const router = useRouter();
  const [orders, setOrders] = useState([]);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!getSession()) { router.replace("/dashboard/masuk"); return; }
    setOrders(getOrders());
  }, [router]);

  function cancel(id) {
    const list = getOrders();
    const o = list.find((x) => x.id === id);
    if (!o || o.status !== "Menunggu driver") return;
    if (o.pay === "Saldo") {
      setBalance(getBalance() + o.total);
      addMutation({ kind: "refund", label: `Refund ${o.name} · ${o.variant}`, amount: o.total, pay: "Saldo" });
    }
    const next = list.map((x) => (x.id === id ? { ...x, status: "Dibatalkan" } : x));
    writeJSON("tinulung-orders", next);
    setOrders(next);
    setMsg(o.pay === "Saldo" ? `Pesanan dibatalkan. ${rupiah(o.total)} kembali ke saldo kamu.` : "Pesanan dibatalkan.");
  }

  return (
    <>
      <h1>Pesanan</h1>
      <p className="lead">Riwayat pesananmu di Tinulung.</p>
      {msg && <p>{msg}</p>}
      {orders.length === 0 && <p>Belum ada pesanan. Pesan lewat tab Pesan.</p>}
      {orders.map((o) => (
        <div className="card" key={o.id}>
          <p><strong>{o.name} · {o.variant}</strong> — {o.status}</p>
          <p>{o.jemput} → {o.tujuan}</p>
          <p>Jarak {o.km} km · Total {rupiah(o.total)} · Bayar {o.pay}</p>
          {o.catatan && <p>Catatan: {o.catatan}</p>}
          {o.status === "Menunggu driver" && (
            <button className="btn btn-ghost" onClick={() => cancel(o.id)}>Batalkan pesanan</button>
          )}
        </div>
      ))}
    </>
  );
}
