"use client";
import { useEffect, useState } from "react";
import { rupiah } from "../lib/fares";
import { apiFetch, driverHeaders } from "../lib/tinulung-api";

// Kartu tawaran order untuk driver (pola Kemana: dialog tawaran
// menampilkan nama penumpang, tarif, jarak, jemput & tujuan, lalu
// tombol Terima/Tolak). Dipolling tiap 5 detik selama driver masuk
// dashboard — tawaran baru (offer 30 detik) muncul tanpa reload.
// Terima/Tolak -> POST /api/tinulung/dispatch/[attemptId]/respond.
// Tarif tampil di sini karena ini info internal driver, bukan halaman
// pelanggan. Nomor HP penumpang tidak ditampilkan (hanya nama).
export default function DriverOfferCard({ onRespond }) {
  const [offers, setOffers] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const r = await apiFetch("/dispatch/offers", { headers: driverHeaders() });
      if (cancelled) return;
      if (r.ok) setOffers(Array.isArray(r.data?.offers) ? r.data.offers : []);
    }
    load();
    const poll = setInterval(load, 5000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      cancelled = true;
      clearInterval(poll);
      clearInterval(clock);
    };
  }, []);

  async function respond(offer, action) {
    setBusyId(offer.attempt_id);
    setMsg("");
    const r = await apiFetch(`/dispatch/${offer.attempt_id}/respond`, {
      method: "POST",
      headers: driverHeaders(),
      body: { action },
    });
    setBusyId(null);
    if (r.ok) {
      setOffers((list) => list.filter((o) => o.attempt_id !== offer.attempt_id));
      setMsg(action === "ACCEPT" ? "Order diterima — selamat jalan!" : "Tawaran ditolak.");
      if (onRespond) onRespond(r.data);
    } else {
      setMsg(
        r.error === "unavailable"
          ? "Jawaban belum bisa dikirim — layanan dispatch belum aktif."
          : `Gagal menjawab tawaran: ${r.error}`,
      );
    }
  }

  if (offers.length === 0) return null;

  return (
    <div style={{ marginBottom: "1rem" }}>
      <h2>Tawaran order masuk</h2>
      {msg && <p>{msg}</p>}
      {offers.map((o) => {
        const secondsLeft = Math.max(
          0,
          Math.ceil((new Date(o.expires_at).getTime() - now) / 1000),
        );
        return (
          <div
            key={o.attempt_id}
            className="card"
            style={{ border: "2px solid #274ba7", background: "#eef4ff" }}
          >
            <p style={{ margin: "0 0 0.25rem", fontWeight: 800, color: "#274ba7" }}>
              Order baru · {o.service_type || ""} {o.variant || ""} — jawab dalam {secondsLeft} detik
            </p>
            <p style={{ margin: "0.25rem 0" }}>
              Penumpang: <strong>{o.customer_name || "Penumpang"}</strong>
            </p>
            <p style={{ margin: "0.25rem 0" }}>
              {o.pickup_address || "—"} → {o.destination_address || "—"}
            </p>
            <p style={{ margin: "0.25rem 0" }}>
              {o.distance_km != null ? `Jarak ${String(o.distance_km).replace(".", ",")} km · ` : ""}
              Tarif: <strong>{o.total_fare != null ? rupiah(o.total_fare) : "—"}</strong>
              {o.payment_method ? ` · Bayar ${o.payment_method}` : ""}
            </p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
              <button
                type="button"
                className="btn"
                disabled={busyId === o.attempt_id}
                onClick={() => respond(o, "ACCEPT")}
              >
                Terima order
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busyId === o.attempt_id}
                onClick={() => respond(o, "REJECT")}
              >
                Tolak
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
