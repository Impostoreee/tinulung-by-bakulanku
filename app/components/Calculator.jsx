"use client";
import { useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah } from "../lib/fares";

const DISTANCES = [2, 5, 10, 20, 35];

// Layanan kalkulator → kelompok ubin /pesan-cepat (sama seperti TILE_GROUPS
// di QuickOrder): varian layanan dibuka di kelompok ubinnya.
const TILE_GROUP = {
  motor: "motor", bike_comfort: "motor",
  hemat: "hemat", xl: "hemat",
  dmotor: "dmotor", dmobil: "dmotor", dhemat: "dmotor",
  tmart: "tmart", tshop: "tshop",
};

export default function Calculator() {
  const [svcId, setSvcId] = useState("hemat");
  const [km, setKm] = useState(5);
  const svc = SERVICES.find((s) => s.id === svcId);
  const total = totalFare(svc, km);
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Hitung tarifmu</h2>
      <p>Pilih layanannya, lalu atur jarak tempuhnya — total tarif langsung terhitung dan tampil apa adanya.</p>
      <div className="svc-row calc-picker">
        {SERVICES.map((s) => (
          <button key={s.id} className={`svc-chip${s.id === svcId ? " active" : ""}`} onClick={() => setSvcId(s.id)}>
            <span className="nm">{s.name}</span>
            <span style={{ display: "block", fontSize: "0.9rem", color: "#274ba7", fontWeight: 700 }}>{s.variant}</span>
            <span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia"}</span>
            <span style={{ display: "block", fontSize: "0.85rem", color: "#5b6b8c", marginTop: "0.25rem" }}>{s.meta}</span>
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: "1rem" }}><label>Jarak tempuh: {km} km</label>
        <input type="range" min="1" max="35" value={km} onChange={(e) => setKm(Number(e.target.value))} style={{ width: "100%" }} />
        <div className="chips">{DISTANCES.map((d) => (<button key={d} className={`chip${km === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
      </div>
      <p style={{ fontSize: "0.9rem" }}>Jarak adalah estimasi rute jalan — di halaman Pesan Cepat, jarak dihitung otomatis dari rute OpenStreetMap begitu alamat jemput dan tujuan dipilih. Jarak final mengikuti rute yang ditempuh dan dikonfirmasi saat pesanan diproses.</p>
      <div className="total-box">
        <div><p>Total yang kamu bayar</p><div className="amt">{svc.comingSoon ? "Segera" : rupiah(total)}</div><p>{svc.name} · {svc.variant} · jarak {km} km{svc.comingSoon ? " — tarif menyusul" : ""}</p></div>
      </div>
      <div style={{ marginTop: "1rem" }}>{svc.comingSoon ? <Link className="btn" href="/layanan">Lihat Layanan →</Link> : <Link className="btn" href={`/pesan-cepat?service=${TILE_GROUP[svc.id] || "motor"}`}>Pesan dengan tarif ini →</Link>}</div>
    </div>
  );
}
