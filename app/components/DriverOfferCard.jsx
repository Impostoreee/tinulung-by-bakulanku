"use client";
import { useEffect, useState } from "react";
import { rupiah } from "../lib/fares";
import { apiFetch, driverHeaders } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";

// Kartu tawaran order untuk driver (pola Kemana: dialog tawaran
// menampilkan nama penumpang, tarif, jarak, jemput & tujuan, lalu
// tombol Terima/Tolak). Dipolling tiap 5 detik selama driver masuk
// dashboard — tawaran baru (offer 30 detik) muncul tanpa reload.
// Terima/Tolak -> POST /api/tinulung/dispatch/[attemptId]/respond.
// Tarif tampil di sini karena ini info internal driver, bukan halaman
// pelanggan. Nomor HP penumpang tidak ditampilkan (hanya nama).
// Batch C: tawaran order makanan menampilkan nama warung + ringkasan
// item dari food_order (serializeOrder) BILA payload offers
// meneruskannya — tanpa data pelanggan tambahan. Payload offers saat
// ini (GET /dispatch/offers) belum meneruskan food_order, jadi blok
// ini tampil otomatis begitu backend menambahkannya.
export default function DriverOfferCard({ onRespond }) {
  const { t } = useLanguage();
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
      setMsg(action === "ACCEPT" ? t("dash.offer.accepted") : t("dash.offer.rejected"));
      if (onRespond) onRespond(r.data);
    } else {
      setMsg(
        r.error === "unavailable"
          ? t("dash.offer.unavailable")
          : t("dash.offer.failed").replace("{error}", r.error),
      );
    }
  }

  if (offers.length === 0) return null;

  return (
    <div style={{ marginBottom: "1rem" }}>
      <h2>{t("dash.offer.title")}</h2>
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
              {t("dash.offer.new").replace("{service}", o.service_type || "").replace("{variant}", o.variant || "").replace("{sec}", String(secondsLeft))}
            </p>
            <p style={{ margin: "0.25rem 0" }}>
              {t("dash.offer.passenger")}<strong>{o.customer_name || t("dash.offer.passengerDefault")}</strong>
            </p>
            {o.food_order && (() => {
              const merchantName =
                o.food_order.merchant_nama || o.food_order.merchant_name || o.food_order.nama || null;
              const itemsText = (Array.isArray(o.food_order.items) ? o.food_order.items : [])
                .map((it) => {
                  const nama = it?.nama || it?.name || "";
                  if (!nama) return null;
                  const qty = Number(it?.qty ?? it?.quantity ?? 1);
                  return `${Number.isFinite(qty) && qty > 0 ? Math.round(qty) : 1}× ${nama}`;
                })
                .filter(Boolean)
                .join(", ");
              if (!merchantName && !itemsText) return null;
              return (
                <div style={{ margin: "0.25rem 0", padding: "0.5rem 0.75rem", borderLeft: "3px solid #f97316", background: "#fff7ed", borderRadius: "0 8px 8px 0" }}>
                  <p style={{ margin: 0, fontWeight: 700 }}>{t("dash.offer.foodTitle")}</p>
                  {merchantName && (
                    <p style={{ margin: "0.15rem 0 0" }}>
                      {t("dash.offer.foodAt").replace("{merchant}", merchantName)}
                    </p>
                  )}
                  {itemsText && (
                    <p style={{ margin: "0.15rem 0 0" }}>
                      {t("dash.offer.foodItems").replace("{items}", itemsText)}
                    </p>
                  )}
                </div>
              );
            })()}
            <p style={{ margin: "0.25rem 0" }}>
              {o.pickup_address || "—"} → {o.destination_address || "—"}
            </p>
            {Array.isArray(o.stops) && o.stops.length > 0 && (
              <div style={{ margin: "0.25rem 0", paddingLeft: "0.75rem", borderLeft: "3px solid #f97316" }}>
                {o.stops.map((st, i) => (
                  <p key={i} style={{ margin: "0.15rem 0" }}>
                    {t("order.stopLabel").replace("{n}", String(i + 1))}: {st.address || "—"}
                  </p>
                ))}
              </div>
            )}
            <p style={{ margin: "0.25rem 0" }}>
              {o.distance_km != null ? t("dash.offer.distance").replace("{km}", String(o.distance_km).replace(".", ",")) : ""}
              {t("dash.offer.fare")}<strong>{o.total_fare != null ? rupiah(o.total_fare) : "—"}</strong>
              {o.payment_method ? t("dash.offer.pay").replace("{method}", o.payment_method) : ""}
            </p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
              <button
                type="button"
                className="btn"
                disabled={busyId === o.attempt_id}
                onClick={() => respond(o, "ACCEPT")}
              >
                {t("dash.offer.accept")}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busyId === o.attempt_id}
                onClick={() => respond(o, "REJECT")}
              >
                {t("dash.offer.reject")}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
