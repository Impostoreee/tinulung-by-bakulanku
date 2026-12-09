"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SERVICES, totalFare, rupiah } from "../lib/fares";
import { routeBetween } from "../lib/osm";
import OsmMap from "./OsmMap";
import AddressInput from "./AddressInput";
import { getBalance, setBalance, getOrders, writeJSON, addMutation } from "../lib/dashboard";

// Form pemesanan dashboard: pilih layanan, jarak, jemput/tujuan, bayar
// Saldo/Tunai/QRIS. Total tampil langsung, tanpa harga /km. T-Food belum
// bisa dipesan (comingSoon). Saldo dipotong dari dompet dashboard lokal.
export default function DashboardOrderForm() {
  const router = useRouter();
  const [serviceId, setServiceId] = useState("motor");
  const [km, setKm] = useState(5);
  const [jemput, setJemput] = useState("");
  const [tujuan, setTujuan] = useState("");
  const [jemputPlace, setJemputPlace] = useState(null);
  const [tujuanPlace, setTujuanPlace] = useState(null);
  const [route, setRoute] = useState(null);
  const [auto, setAuto] = useState({ status: "idle", km: null, minutes: null });
  const [catatan, setCatatan] = useState("");
  const [pay, setPay] = useState("Saldo");
  const [msg, setMsg] = useState("");

  const service = SERVICES.find((s) => s.id === serviceId) || SERVICES[0];
  const total = totalFare(service, km);

  // Jarak otomatis dari rute jalan (OSRM, OpenStreetMap) begitu jemput &
  // tujuan dipilih. Gagal → tetap jarak manual, tanpa error mentah.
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
        setKm(r.km);
        setAuto({ status: "ok", km: r.km, minutes: r.minutes });
      })
      .catch(() => {
        if (!cancelled) setAuto({ status: "failed", km: null, minutes: null });
      });
    return () => {
      cancelled = true;
    };
  }, [jemputPlace, tujuanPlace]);

  function submit(e) {
    e.preventDefault();
    if (service.comingSoon || total == null) { setMsg("T-Food masih Segera — tarifnya menyusul, belum bisa dipesan."); return; }
    if (!jemput || !tujuan) { setMsg("Isi alamat jemput dan tujuan dulu ya."); return; }
    if (!km || km < 1 || km > 100) { setMsg("Jarak 1–100 km."); return; }
    const balance = getBalance();
    if (pay === "Saldo" && balance < total) {
      setMsg(`Saldo kurang (Rp${balance.toLocaleString("id-ID")}). Top up dulu atau pilih Tunai/QRIS.`);
      return;
    }
    if (pay === "Saldo") {
      setBalance(balance - total);
      addMutation({ kind: "order", label: `Bayar ${service.name} · ${service.variant}`, amount: -total, pay });
    }
    const orders = getOrders();
    orders.unshift({
      id: "T" + Date.now(),
      serviceId: service.id,
      name: service.name,
      variant: service.variant,
      km,
      total,
      pay,
      status: "Menunggu driver",
      jemput,
      tujuan,
      catatan,
      at: new Date().toISOString(),
    });
    writeJSON("tinulung-orders", orders.slice(0, 100));
    router.push("/dashboard/pesanan");
  }

  return (
    <form onSubmit={submit} className="card">
      <div className="field">
        <label>Layanan</label>
        <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {SERVICES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.variant}{s.comingSoon ? " (Segera)" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="field"><label>Jarak (km)</label><input type="number" min={1} max={100} value={km} onChange={(e) => setKm(Number(e.target.value))} />
        {auto.status === "loading" && <small style={{ color: "#5b6b8c" }}>Menghitung jarak dari rute…</small>}
        {auto.status === "ok" && <small style={{ color: "#274ba7", fontWeight: 600 }}>Jarak dihitung otomatis dari rute: {auto.km} km · ±{auto.minutes} menit</small>}
        {auto.status === "failed" && <small style={{ color: "#5b6b8c" }}>Jarak otomatis belum tersedia — isi jarak manual di atas ya.</small>}
      </div>
      <AddressInput label="Alamat jemput" value={jemput} onChange={(v) => { setJemput(v); setJemputPlace(null); }} onSelect={setJemputPlace} placeholder="cth. Alun-Alun Ponorogo" />
      <AddressInput label="Alamat tujuan" value={tujuan} onChange={(v) => { setTujuan(v); setTujuanPlace(null); }} onSelect={setTujuanPlace} placeholder="cth. Stasiun Madiun" />
      <div className="map-wrap" style={{ marginBottom: "1rem" }}>
        <OsmMap pickup={jemputPlace} dest={tujuanPlace} route={route} height={260} />
      </div>
      <div className="field"><label>Catatan (opsional)</label><input value={catatan} onChange={(e) => setCatatan(e.target.value)} /></div>
      <div className="field">
        <label>Cara bayar</label>
        <div className="chips">
          {["Saldo", "Tunai", "QRIS"].map((m) => (
            <button type="button" key={m} className={"chip" + (pay === m ? " active" : "")} onClick={() => setPay(m)}>{m}</button>
          ))}
        </div>
      </div>
      <p><strong>Total: {total == null ? "Segera" : rupiah(total)}</strong></p>
      {pay === "Saldo" && <p style={{ fontSize: "0.9rem" }}>Saldo kamu: {rupiah(getBalance())}</p>}
      <button className="btn" type="submit" style={{ width: "100%" }} disabled={service.comingSoon}>Pesan Sekarang</button>
      {msg && <p>{msg}</p>}
    </form>
  );
}
