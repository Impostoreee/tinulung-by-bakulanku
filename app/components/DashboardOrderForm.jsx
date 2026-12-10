"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SERVICES, totalFare, rupiah } from "../lib/fares";
import { routeBetween } from "../lib/osm";
import OrderMapPanel from "./OrderMapPanel";
import AddressInput from "./AddressInput";
import { getBalance, setBalance, getOrders, writeJSON, addMutation } from "../lib/dashboard";

const CATEGORIES = [
  { id: "all", label: "Semua layanan", kinds: null },
  { id: "penumpang", label: "Penumpang", kinds: ["Penumpang"] },
  { id: "delivery", label: "Antar paket", kinds: ["Delivery"] },
  { id: "makanan", label: "Makanan", kinds: ["Makanan"] },
];
const PAYMENTS = ["Saldo", "Tunai", "QRIS"];

function kmText(km) {
  return String(km).replace(".", ",");
}

// Form pemesanan dashboard, sheet ala dashboard Nujek: peta
// OpenStreetMap full-width di atas, sheet "Mau ke mana?" di bawah.
// Layanan dan tarif BARU MUNCUL setelah tujuan dipilih; setelah rute
// dipilih tampil pill jarak & waktu dari OSRM dan garis rute di peta.
// Bayar Saldo/Tunai/QRIS, total tampil langsung, tanpa harga /km.
// T-Food belum bisa dipesan (comingSoon). Saldo dipotong dari dompet
// dashboard lokal.
export default function DashboardOrderForm() {
  const router = useRouter();
  const [serviceId, setServiceId] = useState("motor");
  const [category, setCategory] = useState("all");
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
  const [pickMode, setPickMode] = useState(null);

  const cat = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];
  const visibleServices = cat.kinds
    ? SERVICES.filter((s) => cat.kinds.includes(s.kind))
    : SERVICES;
  // Bila kategori diganti dan layanan terpilih tidak ada di kategori
  // itu, pindah otomatis ke layanan pertama di kategori tersebut.
  useEffect(() => {
    if (!visibleServices.some((s) => s.id === serviceId)) {
      setServiceId(visibleServices[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);
  const service = SERVICES.find((s) => s.id === serviceId) || SERVICES[0];
  const total = totalFare(service, km);
  const hasDest = !!tujuanPlace;
  const routePill =
    auto.status === "ok" ? `${kmText(auto.km)} km ~${auto.minutes} menit` : null;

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

  function placePicked(which, place) {
    if (which === "pickup") {
      setJemput(place.short);
      setJemputPlace(place);
    } else {
      setTujuan(place.short);
      setTujuanPlace(place);
    }
  }
  function textPicked(which, text) {
    if (which === "pickup") {
      setJemput(text);
      setJemputPlace(null);
    } else {
      setTujuan(text);
      setTujuanPlace(null);
    }
  }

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
      jemputLat: jemputPlace ? jemputPlace.lat : null,
      jemputLon: jemputPlace ? jemputPlace.lon : null,
      tujuanLat: tujuanPlace ? tujuanPlace.lat : null,
      tujuanLon: tujuanPlace ? tujuanPlace.lon : null,
      catatan,
      at: new Date().toISOString(),
    });
    writeJSON("tinulung-orders", orders.slice(0, 100));
    router.push("/dashboard/pesanan");
  }

  return (
    <div className="order-nujek">
      <OrderMapPanel
        pickupPlace={jemputPlace}
        destPlace={tujuanPlace}
        route={route}
        pickMode={pickMode}
        onPickMode={setPickMode}
        onPlacePicked={placePicked}
        onTextPicked={textPicked}
        routePill={routePill}
        height={300}
      />
      <form onSubmit={submit} className="sheet order-sheet">
        <h2>Mau ke mana?</h2>
        <p className="sheet-sub">Pilih lokasi tujuan Anda</p>
        <p className="region-label">📍 Karesidenan Madiun</p>
        <AddressInput label="Alamat jemput" value={jemput} onChange={(v) => { setJemput(v); setJemputPlace(null); }} onSelect={(p) => placePicked("pickup", p)} placeholder="cth. Alun-Alun Ponorogo" />
        <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "pickup" ? null : "pickup")}>
          📍 Pilih dari peta
        </button>
        <AddressInput label="Alamat tujuan — Mau kemana?" value={tujuan} onChange={(v) => { setTujuan(v); setTujuanPlace(null); }} onSelect={(p) => placePicked("dest", p)} placeholder="cth. Stasiun Madiun" />
        <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "dest" ? null : "dest")}>
          📍 Pilih dari peta
        </button>

        {!hasDest ? (
          <p className="sheet-hint">Silakan pilih lokasi tujuan untuk melihat layanan yang tersedia.</p>
        ) : (
          <>
            <div className="field" style={{ marginTop: "1rem" }}>
              <label>Kategori layanan</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Layanan</label>
              <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                {visibleServices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {s.variant}{s.comingSoon ? " (Segera)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="field"><label>Jarak (km)</label><input type="number" min={1} max={100} value={km} onChange={(e) => setKm(Number(e.target.value))} />
              {auto.status === "loading" && <small style={{ color: "#5b6b8c" }}>Menghitung jarak dari rute…</small>}
              {auto.status === "ok" && <small style={{ color: "#274ba7", fontWeight: 600 }}>Jarak dihitung otomatis dari rute: {kmText(auto.km)} km · ±{auto.minutes} menit</small>}
              {auto.status === "failed" && <small style={{ color: "#5b6b8c" }}>Jarak otomatis belum tersedia — isi jarak manual di atas ya.</small>}
            </div>
            <div className="field"><label>Catatan (opsional)</label><input value={catatan} onChange={(e) => setCatatan(e.target.value)} /></div>
            <div className="field">
              <label>Cara bayar</label>
              <select value={pay} onChange={(e) => setPay(e.target.value)}>
                {PAYMENTS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              {pay === "Saldo" && <small style={{ color: "#5b6b8c" }}>Saldo kamu: {rupiah(getBalance())}</small>}
            </div>
            <p><strong>Total: {total == null ? "Segera" : rupiah(total)}</strong> <span style={{ color: "#5b6b8c" }}>· {service.name} {service.variant} · jarak {kmText(km)} km</span></p>
            <button className="btn btn-dark btn-block" type="submit" disabled={service.comingSoon}>
              {service.comingSoon ? "Segera" : `Pesan sekarang · ${service.name} ${service.variant}`}
            </button>
            {msg && <p>{msg}</p>}
          </>
        )}
      </form>
    </div>
  );
}
