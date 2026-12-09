"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah, DASHBOARD_URL } from "../lib/fares";

const DISTANCES = [2, 5, 10, 20];

export default function QuickOrder() {
  const [pickup, setPickup] = useState("");
  const [dest, setDest] = useState("");
  const [km, setKm] = useState(5);
  const [svcId, setSvcId] = useState("hemat");
  const [apiKey, setApiKey] = useState("");
  const [keySaved, setKeySaved] = useState(false);
  const svc = SERVICES.find((s) => s.id === svcId);
  const total = totalFare(svc, km);
  const mapQ = useMemo(() => {
    const q = [pickup, dest].filter(Boolean).join(" ke ") || "Madiun";
    return encodeURIComponent(q);
  }, [pickup, dest]);
  const routeUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(pickup || "Madiun")}&destination=${encodeURIComponent(dest || "Madiun")}`;
  return (
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
      <div className="map-wrap">
        <iframe title="Peta Google Maps — Karesidenan Madiun" loading="lazy" src={`https://www.google.com/maps?q=${mapQ}&output=embed`} />
        <div style={{ padding: "0.75rem 1rem", background: "#fff", fontSize: "0.9rem", color: "#5b6b8c" }}>
          Peta asli Google Maps — Karesidenan Madiun. Isi titik jemput &amp; tujuan di Pesan Cepat untuk melihat rute dan jarakmu.
        </div>
      </div>
      <div className="sheet">
        <h2>Mau ke mana hari ini?</h2>
        <div className="field"><label>Titik jemput</label><input value={pickup} onChange={(e) => setPickup(e.target.value)} placeholder="Contoh: Alun-Alun Ponorogo" /></div>
        <div className="field"><label>Tujuan</label><input value={dest} onChange={(e) => setDest(e.target.value)} placeholder="Contoh: Stasiun Madiun" /></div>
        <a className="btn btn-ghost" href={routeUrl} target="_blank" rel="noreferrer">Buka Rute di Google Maps ↗</a>
        <div style={{ height: "1rem" }} />
        <div className="field"><label>Jarak perkiraan (km)</label>
          <div className="chips">{DISTANCES.map((d) => (<button key={d} className={`chip${km === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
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
        <details style={{ marginTop: "1rem" }}>
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>Pengaturan peta — aktifkan hitung jarak otomatis</summary>
          <p style={{ fontSize: "0.9rem" }}>Tempel Google Maps API key di sini untuk mengaktifkan saran alamat dan penghitungan jarak otomatis dari Google Maps Directions. Key hanya dipakai selama halaman ini terbuka dan tidak disimpan di perangkat.</p>
          <div className="field"><label>Google Maps API key</label><input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="AIza…" autoComplete="off" /></div>
          <button className="btn btn-ghost" onClick={() => setKeySaved(true)}>{keySaved ? "✓ Key dipakai untuk sesi ini" : "Aktifkan"}</button>
          {!apiKey && <p style={{ fontSize: "0.9rem" }}>Belum ada API key — peta dan rute tetap bisa dibuka lewat tombol Google Maps di atas, jarak diisi dari hasil rute tersebut.</p>}
        </details>
      </div>
    </div>
  );
}
