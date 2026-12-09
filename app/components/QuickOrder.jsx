"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah, DASHBOARD_URL } from "../lib/fares";
import { routeBetween, osmDirectionsUrl } from "../lib/osm";
import OsmMap from "./OsmMap";
import AddressInput from "./AddressInput";

const DISTANCES = [2, 5, 10, 20];

export default function QuickOrder() {
  const [pickup, setPickup] = useState("");
  const [dest, setDest] = useState("");
  const [pickupPlace, setPickupPlace] = useState(null);
  const [destPlace, setDestPlace] = useState(null);
  const [route, setRoute] = useState(null);
  const [auto, setAuto] = useState({ status: "idle", km: null, minutes: null });
  const [km, setKm] = useState(5);
  const [svcId, setSvcId] = useState("hemat");
  const svc = SERVICES.find((s) => s.id === svcId);
  const total = totalFare(svc, km);

  // Jarak otomatis dari rute jalan (OSRM) begitu jemput & tujuan dipilih.
  // Gagal → tetap jarak manual, tanpa error mentah ke pelanggan.
  useEffect(() => {
    if (!pickupPlace || !destPlace) return;
    let cancelled = false;
    setAuto({ status: "loading", km: null, minutes: null });
    routeBetween(pickupPlace, destPlace)
      .then((r) => {
        if (cancelled) return;
        if (!r) {
          setAuto({ status: "failed", km: null, minutes: null });
          return;
        }
        setRoute(r.geometry);
        setKm(r.km);
        setAuto({ status: "ok", km: r.km, minutes: r.minutes });
      })
      .catch(() => {
        if (!cancelled) setAuto({ status: "failed", km: null, minutes: null });
      });
    return () => {
      cancelled = true;
    };
  }, [pickupPlace, destPlace]);

  return (
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
      <div className="map-wrap">
        <OsmMap pickup={pickupPlace} dest={destPlace} route={route} />
        <div style={{ padding: "0.75rem 1rem", background: "#fff", fontSize: "0.9rem", color: "#5b6b8c" }}>
          Peta OpenStreetMap — Karesidenan Madiun, gratis tanpa kartu. Pilih
          titik jemput &amp; tujuan dari saran alamat, peta dan jarak rutenya
          tampil otomatis.
        </div>
      </div>
      <div className="sheet">
        <h2>Mau ke mana hari ini?</h2>
        <AddressInput label="Titik jemput" value={pickup} onChange={(v) => { setPickup(v); setPickupPlace(null); }} onSelect={setPickupPlace} placeholder="Contoh: Alun-Alun Ponorogo" />
        <AddressInput label="Tujuan" value={dest} onChange={(v) => { setDest(v); setDestPlace(null); }} onSelect={setDestPlace} placeholder="Contoh: Stasiun Madiun" />
        <a className="btn btn-ghost" href={osmDirectionsUrl(pickupPlace, destPlace)} target="_blank" rel="noreferrer">Buka Rute di OpenStreetMap ↗</a>
        <div style={{ height: "1rem" }} />
        <div className="field"><label>Jarak perkiraan (km)</label>
          <div className="chips">{DISTANCES.map((d) => (<button key={d} className={`chip${km === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
          {auto.status === "loading" && <small style={{ color: "#5b6b8c" }}>Menghitung jarak dari rute…</small>}
          {auto.status === "ok" && <small style={{ color: "#274ba7", fontWeight: 600 }}>Jarak dihitung otomatis dari rute: {auto.km} km · ±{auto.minutes} menit</small>}
          {auto.status === "failed" && <small style={{ color: "#5b6b8c" }}>Jarak otomatis belum tersedia — pilih jarak manual di atas ya.</small>}
        </div>
        <div className="svc-row">
          {SERVICES.map((s) => (
            <button key={s.id} className={`svc-chip${s.id === svcId ? " active" : ""}`} onClick={() => setSvcId(s.id)}>
              <span className="nm">{s.name}</span>
              <span style={{ display: "block", fontSize: "0.9rem", color: "#274ba7", fontWeight: 700 }}>{s.variant}</span>
              <span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia"}</span>
              <span className="pr">{s.comingSoon ? "Segera" : rupiah(totalFare(s, km))}</span>
            </button>
          ))}
        </div>
        <div className="total-box" style={{ marginTop: "1rem" }}>
          <div><p>Total estimasi</p><div className="amt">{svc.comingSoon ? "Segera" : rupiah(total)}</div><p>{svc.name} · {svc.variant} · jarak {km} km — {svc.comingSoon ? "tarif menyusul, belum bisa dipesan." : "total sudah termasuk seluruh biaya perjalanan."}</p></div>
        </div>
        <div style={{ display: "flex", gap: "0.75rem", marginTop: "1rem", flexWrap: "wrap" }}>
          {svc.comingSoon ? <span className="btn" style={{ opacity: 0.55, cursor: "not-allowed" }}>Segera</span> : <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan Sekarang →</a>}
          <Link className="btn btn-ghost" href="/form-pemesanan">Pakai di Form ↓</Link>
        </div>
      </div>
    </div>
  );
}
