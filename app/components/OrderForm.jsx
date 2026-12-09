"use client";
import { useEffect, useMemo, useState } from "react";
import { SERVICES, totalFare, rupiah } from "../lib/fares";
import { routeBetween, osmDirectionsUrl } from "../lib/osm";
import OsmMap from "./OsmMap";
import AddressInput from "./AddressInput";

export default function OrderForm() {
  const [nama, setNama] = useState("");
  const [hp, setHp] = useState("");
  const [svcId, setSvcId] = useState("hemat");
  const [jemput, setJemput] = useState("");
  const [tujuan, setTujuan] = useState("");
  const [jemputPlace, setJemputPlace] = useState(null);
  const [tujuanPlace, setTujuanPlace] = useState(null);
  const [route, setRoute] = useState(null);
  const [auto, setAuto] = useState({ status: "idle", km: null, minutes: null });
  const [jarak, setJarak] = useState(5);
  const [bayar, setBayar] = useState("Tunai ke driver");
  const [catatan, setCatatan] = useState("");
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  const svc = SERVICES.find((s) => s.id === svcId);
  const total = totalFare(svc, jarak);

  // Jarak otomatis dari rute jalan (OSRM) begitu jemput & tujuan dipilih.
  // Gagal → tetap jarak manual, tanpa error mentah ke pelanggan.
  useEffect(() => {
    if (!jemputPlace || !tujuanPlace) return;
    let cancelled = false;
    setAuto({ status: "loading", km: null, minutes: null });
    routeBetween(jemputPlace, tujuanPlace)
      .then((r) => {
        if (cancelled) return;
        if (!r) {
          setAuto({ status: "failed", km: null, minutes: null });
          return;
        }
        setRoute(r.geometry);
        setJarak(r.km);
        setAuto({ status: "ok", km: r.km, minutes: r.minutes });
      })
      .catch(() => {
        if (!cancelled) setAuto({ status: "failed", km: null, minutes: null });
      });
    return () => {
      cancelled = true;
    };
  }, [jemputPlace, tujuanPlace]);

  const text = useMemo(() => {
    return `Halo Tinulung, saya mau pesan:\nLayanan: ${svc.name} (${svc.variant})\nNama: ${nama || "-"}\nNo. HP: ${hp || "-"}\nJemput: ${jemput || "-"}\nTujuan: ${tujuan || "-"}\nJarak: ${jarak} km\nCara bayar: ${bayar}\nCatatan: ${catatan || "-"}\nTotal tarif: ${svc.comingSoon ? "Segera (tarif menyusul)" : rupiah(total)}`;
  }, [svc, nama, hp, jemput, tujuan, jarak, bayar, catatan, total]);
  function buat() {
    if (svc.comingSoon) { setErr("T-Food masih segera hadir — tarifnya menyusul, belum bisa dipesan dulu ya."); return; }
    if (!nama || !hp || !jemput || !tujuan) { setErr("Mohon lengkapi nama, nomor HP, alamat jemput, dan alamat tujuan dulu ya."); return; }
    setErr("");
    document.getElementById("ringkasan")?.scrollIntoView({ behavior: "smooth" });
  }
  async function salin() {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setCopied(false); }
  }
  return (
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
      <div className="card">
        <div className="field"><label>Nama kamu</label><input value={nama} onChange={(e) => setNama(e.target.value)} /></div>
        <div className="field"><label>No. HP / WhatsApp (untuk dihubungi)</label><input value={hp} onChange={(e) => setHp(e.target.value)} /></div>
        <div className="field"><label>Layanan</label>
          <select value={svcId} onChange={(e) => setSvcId(e.target.value)}>{SERVICES.map((s) => (<option key={s.id} value={s.id}>{s.name} — {s.variant}{s.comingSoon ? " (Segera)" : ""}</option>))}</select>
        </div>
        <AddressInput label="Alamat jemput / toko" value={jemput} onChange={(v) => { setJemput(v); setJemputPlace(null); }} onSelect={setJemputPlace} placeholder="Contoh: Alun-Alun Ponorogo" />
        <AddressInput label="Alamat tujuan" value={tujuan} onChange={(v) => { setTujuan(v); setTujuanPlace(null); }} onSelect={setTujuanPlace} placeholder="Contoh: Stasiun Madiun" />
        <div className="field"><label>Perkiraan jarak (km)</label><input type="number" min="1" value={jarak} onChange={(e) => setJarak(Number(e.target.value) || 1)} />
          {auto.status === "loading" && <small style={{ color: "#5b6b8c" }}>Menghitung jarak dari rute…</small>}
          {auto.status === "ok" && <small style={{ color: "#274ba7", fontWeight: 600 }}>Jarak dihitung otomatis dari rute: {auto.km} km · ±{auto.minutes} menit</small>}
          {auto.status === "failed" && <small style={{ color: "#5b6b8c" }}>Jarak otomatis belum tersedia — isi jarak manual di atas ya.</small>}
        </div>
        <div className="field"><label>Cara bayar</label>
          <select value={bayar} onChange={(e) => setBayar(e.target.value)}>
            <option>Tunai ke driver</option><option>QRIS</option><option>Saldo Bakulanku</option>
          </select>
        </div>
        <div className="field"><label>Catatan (opsional)</label><textarea rows={3} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Jumlah penumpang, barang yang dibeli / isi paket, patokan, dsb." /></div>
        <div className="map-wrap" style={{ marginBottom: "1rem" }}>
          <OsmMap pickup={jemputPlace} dest={tujuanPlace} route={route} />
        </div>
        <a className="btn btn-ghost" href={osmDirectionsUrl(jemputPlace, tujuanPlace)} target="_blank" rel="noreferrer">Buka Rute di OpenStreetMap ↗</a>
        {err && <p style={{ color: "#b91c1c" }}>{err}</p>}
        <div style={{ display: "flex", gap: "0.75rem", marginTop: "1rem", flexWrap: "wrap" }}>
          <button className="btn" onClick={buat}>Buat Ringkasan Pesanan</button>
          <button className="btn btn-ghost" onClick={() => { setNama(""); setHp(""); setJemput(""); setTujuan(""); setCatatan(""); setErr(""); }}>Ulangi</button>
        </div>
      </div>
      <div className="card" id="ringkasan">
        <h3>Ringkasan tarif</h3>
        <p>{svc.name} · {svc.variant} · {jarak} km</p>
        <div className="svc-price">{svc.comingSoon ? "Segera" : rupiah(total)}</div>
        <p>{svc.comingSoon ? "Tarif menyusul — T-Food segera hadir." : "Sudah termasuk seluruh biaya perjalanan."}</p>
        <div className="wa-note">
          <strong>📲 Pengiriman via WhatsApp — nomor menyusul</strong>
          <p>Nomor WhatsApp admin Tinulung sedang disiapkan. Sementara ini, buat ringkasannya lalu salin teks pesanannya — begitu nomor aktif, tombol kirim WhatsApp akan langsung terhubung ke admin tanpa perlu isi form lagi.</p>
        </div>
        <h3 style={{ marginTop: "1.25rem" }}>Teks pesananmu</h3>
        <pre style={{ whiteSpace: "pre-wrap", background: "#f4f7fd", padding: "1rem", borderRadius: "12px", font: "inherit", fontSize: "0.92rem" }}>{text}</pre>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <button className="btn" onClick={salin}>{copied ? "✓ Teks pesanan tersalin" : "Salin Teks Pesanan"}</button>
          <button className="btn" disabled title="Nomor WhatsApp admin sedang disiapkan">Kirim via WhatsApp — Segera</button>
        </div>
        {copied && <p>✓ Teks pesanan tersalin. Tempelkan ke WhatsApp admin begitu nomornya diumumkan.</p>}
      </div>
    </div>
  );
}
