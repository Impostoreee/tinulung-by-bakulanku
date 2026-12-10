"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SERVICES, totalFare, rupiah } from "../lib/fares";
import { routeBetween, locateMe } from "../lib/osm";
import OrderMapPanel from "./OrderMapPanel";
import AddressInput from "./AddressInput";
import ServiceIcon from "./ServiceIcon";
import { getBalance, setBalance, getOrders, writeJSON, addMutation } from "../lib/dashboard";
import { useLeaveGuard } from "../lib/leave-guard";

const CATEGORIES = [
  { id: "all", label: "Semua layanan", kinds: null },
  { id: "penumpang", label: "Penumpang", kinds: ["Penumpang"] },
  { id: "delivery", label: "Antar paket", kinds: ["Delivery"] },
  { id: "belanja", label: "Belanja", kinds: ["Belanja"] },
  { id: "makanan", label: "Makanan", kinds: ["Makanan"] },
];
const PAYMENTS = ["Saldo", "Tunai", "QRIS"];
const SERVICE_ICON = {
  motor: "motor",
  bike_comfort: "motor",
  hemat: "car",
  xl: "car",
  dmotor: "box",
  dmobil: "box",
  dhemat: "box",
  tmart: "home",
  tshop: "tag",
  tfood: "food",
};
const DISTANCES = [2, 5, 10, 20];

function kmText(km) {
  return String(km).replace(".", ",");
}

// Form pemesanan dashboard, sheet ala dashboard Nujek: peta
// OpenStreetMap full-width di atas, sheet "Mau ke mana?" di bawah.
// BERBEDA dari Nujek: pilihan pemesanan (kategori, layanan, tarif,
// tombol "Pesan sekarang") TAMPIL SEJAK AWAL dengan jarak contoh 5 km —
// jangan sembunyikan di balik tujuan, supaya halaman tidak terlihat
// kosong/rusak. Setelah jemput & tujuan terisi, jarak dihitung otomatis
// dari rute OSRM dan peta berpindah ke rute. Bayar Saldo/Tunai/QRIS,
// total tampil langsung, tanpa harga /km. T-Food belum bisa dipesan
// (comingSoon). Saldo dipotong dari dompet dashboard lokal.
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
  // Kolom layanan baru: nama toko + daftar belanja + perkiraan harga
  // barang (T-Mart/T-Shop) dan berat paket (T-Delivere Hemat).
  const [storeName, setStoreName] = useState("");
  const [shoppingList, setShoppingList] = useState("");
  const [goodsEstimate, setGoodsEstimate] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [pickMode, setPickMode] = useState(null);
  const [locating, setLocating] = useState(false);
  const [sending, setSending] = useState(false);

  // Pengaman keluar halaman saat order sedang dikirim (pola Ayo-Jek:
  // jangan sampai pelanggan pergi / menekan kembali tanpa sadar saat
  // pemesanan berjalan dan order terkirim dua kali).
  useLeaveGuard(
    sending,
    "Pesananmu sedang dikirim — yakin mau meninggalkan halaman ini? Pesanan bisa terkirim dua kali.",
  );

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
  const routePill =
    auto.status === "ok" ? `${kmText(auto.km)} km ~${auto.minutes} menit` : null;
  // Tarif baru pasti setelah rute jemput→tujuan terhitung; sebelumnya
  // yang tampil adalah tarif jarak contoh.
  const fareIsEstimate = auto.status !== "ok";

  // Jemput diisi otomatis dari geolokasi perangkat bila diizinkan,
  // supaya jarak rute bisa dihitung tanpa menunggu ketikan manual.
  useEffect(() => {
    let cancelled = false;
    setLocating(true);
    locateMe()
      .then((p) => {
        if (!cancelled && p) {
          setJemput(p.short);
          setJemputPlace(p);
        }
      })
      .finally(() => {
        if (!cancelled) setLocating(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function useMyLocation() {
    setLocating(true);
    const p = await locateMe();
    setLocating(false);
    if (p) {
      setJemput(p.short);
      setJemputPlace(p);
    }
  }

  // Jarak otomatis dari rute jalan (OSRM, OpenStreetMap) begitu jemput &
  // tujuan dipilih. Bila salah satu titik belum terisi, rute dibersihkan
  // dan tarif kembali ke jarak contoh.
  useEffect(() => {
    if (!jemputPlace || !tujuanPlace) {
      setRoute(null);
      setAuto({ status: "idle", km: null, minutes: null });
      return;
    }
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
    if (sending) return; // cegah kirim ganda (klik dua kali).
    if (service.comingSoon || total == null) { setMsg("T-Food masih Segera, tarifnya menyusul, belum bisa dipesan."); return; }
    if (!jemput || !tujuan) { setMsg("Isi alamat jemput dan tujuan dulu ya."); return; }
    if (!km || km < 1 || km > 100) { setMsg("Jarak 1 sampai 100 km."); return; }
    // Batas layanan baru: Delivery Hemat maks 15 km & maks 5 kg;
    // T-Mart/T-Shop wajib nama toko + daftar belanja.
    if (serviceId === "dhemat") {
      if (km > 15) { setMsg("Delivery Hemat hanya untuk jarak maks. 15 km. Untuk jarak lebih jauh, pilih Delivery Motor."); return; }
      const w = Number(weightKg);
      if (!weightKg || !Number.isFinite(w) || w <= 0) { setMsg("Isi berat paket (kg) untuk Delivery Hemat."); return; }
      if (w > 5) { setMsg("Delivery Hemat hanya untuk paket maks. 5 kg. Untuk paket lebih berat, pilih Delivery Motor."); return; }
    }
    if (serviceId === "tmart" || serviceId === "tshop") {
      if (!storeName.trim()) { setMsg("Isi nama toko tempat driver belanja."); return; }
      if (!shoppingList.trim()) { setMsg("Isi daftar belanja."); return; }
    }
    const balance = getBalance();
    if (pay === "Saldo" && balance < total) {
      setMsg(`Saldo kurang (Rp${balance.toLocaleString("id-ID")}). Top up dulu atau pilih Tunai/QRIS.`);
      return;
    }
    setSending(true);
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
      store_name: serviceId === "tmart" || serviceId === "tshop" ? storeName.trim() : null,
      shopping_list: serviceId === "tmart" || serviceId === "tshop" ? shoppingList.trim() : null,
      goods_estimate: (serviceId === "tmart" || serviceId === "tshop") && goodsEstimate !== "" ? Math.round(Number(goodsEstimate)) || null : null,
      package_weight_kg: serviceId === "dhemat" ? Number(weightKg) : null,
      at: new Date().toISOString(),
    });
    writeJSON("tinulung-orders", orders.slice(0, 100));
    router.push("/dashboard/aktivitas");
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
        <p className="region-label"><span className="inline-icon"><ServiceIcon name="pin" size={18} /></span>Karesidenan Madiun</p>
        <AddressInput label="Alamat jemput" value={jemput} onChange={(v) => { setJemput(v); setJemputPlace(null); }} onSelect={(p) => placePicked("pickup", p)} placeholder="cth. Alun-Alun Ponorogo" />
        <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "pickup" ? null : "pickup")}>
          <ServiceIcon name="pin" size={16} /> Pilih dari peta
        </button>
        <button type="button" className="pick-map-btn" onClick={useMyLocation} disabled={locating} style={{ marginLeft: "1rem" }}>
          <ServiceIcon name="target" size={16} /> {locating ? "Mendeteksi lokasi…" : "Pakai lokasi saya"}
        </button>
        <AddressInput label="Alamat tujuan: Mau kemana?" value={tujuan} onChange={(v) => { setTujuan(v); setTujuanPlace(null); }} onSelect={(p) => placePicked("dest", p)} placeholder="cth. Stasiun Madiun" />
        <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "dest" ? null : "dest")}>
          <ServiceIcon name="pin" size={16} /> Pilih dari peta
        </button>

        {fareIsEstimate && (
          <p className="sheet-hint">Tarif di bawah ini memakai jarak contoh {kmText(km)} km, isi jemput &amp; tujuan untuk tarif pasti dari jarak sebenarnya.</p>
        )}

        {/* Tab pill ala sub-nav Gojek: menggantikan <select> native. */}
        <div className="field" style={{ marginTop: "1rem" }}>
          <span className="field-label" id="do-cat-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>Kategori layanan</span>
          <div className="pill-tabs" role="group" aria-labelledby="do-cat-label">
            {CATEGORIES.map((c) => (
              <button type="button" key={c.id} className="pill-tab" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.label}</button>
            ))}
          </div>
        </div>
        <div className="field"><label>Jarak perkiraan (km)</label>
          <div className="chips">{DISTANCES.map((d) => (<button type="button" key={d} className={`chip${km === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
          {auto.status === "loading" && <small style={{ color: "#5b6b8c" }}>Menghitung jarak dari rute…</small>}
          {auto.status === "ok" && <small style={{ color: "#274ba7", fontWeight: 600 }}>Jarak dihitung otomatis dari rute: {kmText(auto.km)} km · ±{auto.minutes} menit</small>}
          {auto.status === "failed" && <small style={{ color: "#5b6b8c" }}>Jarak otomatis belum tersedia, isi jemput &amp; tujuan untuk jarak sebenarnya, atau pilih jarak perkiraan di atas.</small>}
          {auto.status === "idle" && <small style={{ color: "#5b6b8c" }}>Jarak perkiraan, isi jemput &amp; tujuan untuk jarak sebenarnya.</small>}
        </div>
        {/* Baris layanan ala Gojek: ikon + nama + tarif total, satu baris
            penuh lebar per layanan; yang terpilih ditandai penuh. */}
        <div className="svc-list">
          {visibleServices.map((s) => (
            <button key={s.id} type="button" className="svc-row" aria-pressed={s.id === serviceId} onClick={() => setServiceId(s.id)}>
              <span className="svc-row-icon tint-blue"><ServiceIcon name={SERVICE_ICON[s.id]} size={26} /></span>
              <span className="svc-row-body">
                <span className="svc-row-name">{s.name}</span>
                <span className="svc-row-variant">{s.variant}</span>
                <span className="badge"><span className="dot" /> {s.comingSoon ? "Segera" : "Tersedia"}</span>
              </span>
              <span className="svc-row-price">{s.comingSoon ? <small>Tarif menyusul</small> : rupiah(totalFare(s, km))}</span>
              <span className="svc-row-chev"><ServiceIcon name="chevron" size={22} /></span>
            </button>
          ))}
        </div>
        <div className="field"><label>Catatan (opsional)</label><input value={catatan} onChange={(e) => setCatatan(e.target.value)} /></div>
        {/* Kolom layanan baru: berat paket (Delivery Hemat) dan
            toko + daftar belanja + perkiraan harga barang (T-Mart/T-Shop).
            Harga barang dibayar terpisah saat barang diterima (tunai). */}
        {serviceId === "dhemat" && (
          <div className="field"><label>Berat paket (kg) — maks. 5 kg</label><input type="number" min="0.1" step="0.1" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder="cth. 2" inputMode="decimal" /><small style={{ color: "#5b6b8c" }}>Delivery Hemat: sampai di hari yang sama (6–8 jam), maks. jarak 15 km.</small></div>
        )}
        {(serviceId === "tmart" || serviceId === "tshop") && (
          <>
            <div className="field"><label>Nama toko</label><input value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder={serviceId === "tmart" ? "cth. Alfamart Jl. Anggrek" : "cth. Toko Bangunan Jaya"} /></div>
            <div className="field"><label>Daftar belanja</label><textarea rows={3} value={shoppingList} onChange={(e) => setShoppingList(e.target.value)} placeholder="cth. Beras 5 kg, minyak 2 liter, telur 1 kg" /></div>
            <div className="field"><label>Perkiraan harga barang (Rp, opsional)</label><input type="number" min="0" value={goodsEstimate} onChange={(e) => setGoodsEstimate(e.target.value)} placeholder="cth. 150000" inputMode="numeric" /><small style={{ color: "#5b6b8c" }}>Harga barang dibayar terpisah ke driver saat barang diterima (tunai). Ongkir di atas belum termasuk harga barang.</small></div>
          </>
        )}
        <div className="field">
          <span className="field-label" id="do-pay-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>Cara bayar</span>
          <div className="pill-tabs" role="group" aria-labelledby="do-pay-label">
            {PAYMENTS.map((m) => (
              <button type="button" key={m} className="pill-tab" aria-pressed={pay === m} onClick={() => setPay(m)}>{m}</button>
            ))}
          </div>
          {pay === "Saldo" && <small style={{ color: "#5b6b8c" }}>Saldo kamu: {rupiah(getBalance())}</small>}
        </div>
        <p><strong>Total: {total == null ? "Segera" : rupiah(total)}</strong> <span style={{ color: "#5b6b8c" }}>· {service.name} {service.variant} · jarak {kmText(km)} km{ fareIsEstimate ? " (contoh)" : "" }</span></p>
        <button className="btn btn-order btn-block" type="submit" disabled={service.comingSoon || sending}>
          {sending ? "Mengirim pesanan…" : service.comingSoon ? "Belum bisa dipesan" : `Pesan sekarang · ${service.name} ${service.variant} · ${rupiah(total)}`}
        </button>
        {msg && <p>{msg}</p>}
      </form>
    </div>
  );
}
