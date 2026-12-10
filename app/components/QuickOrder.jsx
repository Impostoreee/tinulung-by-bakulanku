"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah, DASHBOARD_URL } from "../lib/fares";
import { routeBetween, osmDirectionsUrl, locateMe } from "../lib/osm";
import OrderMapPanel from "./OrderMapPanel";
import AddressInput from "./AddressInput";
import ServiceIcon from "./ServiceIcon";

// Ikon SVG per layanan (bukan emoji): motor, mobil, paket, makanan,
// rumah (belanja harian), label (personal shopper).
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
const CATEGORIES = [
  { id: "all", label: "Semua layanan", kinds: null },
  { id: "penumpang", label: "Penumpang", kinds: ["Penumpang"] },
  { id: "delivery", label: "Antar paket", kinds: ["Delivery"] },
  { id: "belanja", label: "Belanja", kinds: ["Belanja"] },
  { id: "makanan", label: "Makanan", kinds: ["Makanan"] },
];
const PAYMENTS = ["Tunai", "QRIS", "Saldo Bakulanku"];

function kmText(km) {
  return String(km).replace(".", ",");
}

// Sheet pesan ala dashboard Nujek: peta full-width di atas, sheet
// "Mau ke mana?" di bawahnya. BERBEDA dari Nujek: pilihan pemesanan
// (kategori, layanan, tarif, tombol "Pesan sekarang") TAMPIL SEJAK AWAL
// dengan jarak contoh 5 km — jangan sembunyikan di balik tujuan, supaya
// halaman tidak terlihat kosong/rusak. Setelah jemput & tujuan terisi,
// jarak dihitung otomatis dari rute OSRM dan peta berpindah ke rute.
// Tanpa harga /km, tanpa jumlah driver.
// Prop showOrderOptions: di Beranda (halaman depan) disembunyikan —
// filter kategori + pilihan jarak perkiraan hanya tampil di halaman
// Pesan Cepat, tempat pelanggan memang sedang memilih order. Tanpa
// keduanya, jarak memakai contoh 5 km (atau rute otomatis bila jemput
// & tujuan terisi) dan semua layanan tampil.
export default function QuickOrder({ showOrderOptions = true }) {
  const [pickup, setPickup] = useState("");
  const [dest, setDest] = useState("");
  const [pickupPlace, setPickupPlace] = useState(null);
  const [destPlace, setDestPlace] = useState(null);
  const [route, setRoute] = useState(null);
  const [auto, setAuto] = useState({ status: "idle", km: null, minutes: null });
  const [km, setKm] = useState(5);
  const [svcId, setSvcId] = useState("hemat");
  const [category, setCategory] = useState("all");
  const [pay, setPay] = useState("Tunai");
  const [pickMode, setPickMode] = useState(null);
  const [locating, setLocating] = useState(false);

  const cat = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];
  const visibleServices = cat.kinds
    ? SERVICES.filter((s) => cat.kinds.includes(s.kind))
    : SERVICES;
  // Bila kategori diganti dan layanan terpilih tidak ada di kategori
  // itu, pindah otomatis ke layanan pertama di kategori tersebut.
  useEffect(() => {
    if (!visibleServices.some((s) => s.id === svcId)) {
      setSvcId(visibleServices[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);
  const svc = SERVICES.find((s) => s.id === svcId) || SERVICES[1];
  const total = totalFare(svc, km);
  const routePill =
    auto.status === "ok" ? `${kmText(auto.km)} km ~${auto.minutes} menit` : null;
  // Tarif baru pasti setelah rute jemput→tujuan terhitung; sebelumnya
  // yang tampil adalah tarif jarak contoh.
  const fareIsEstimate = auto.status !== "ok";

  // Jemput diisi otomatis dari geolokasi perangkat bila diizinkan,
  // supaya jarak rute bisa dihitung tanpa menunggu ketikan manual.
  // Gagal/ditolak → diam saja, pengguna isi manual.
  useEffect(() => {
    let cancelled = false;
    setLocating(true);
    locateMe()
      .then((p) => {
        if (!cancelled && p) {
          setPickup(p.short);
          setPickupPlace(p);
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
      setPickup(p.short);
      setPickupPlace(p);
    }
  }

  // Jarak otomatis dari rute jalan (OSRM) begitu jemput & tujuan dipilih.
  // Bila salah satu titik belum terisi, rute dibersihkan dan tarif kembali
  // ke jarak contoh — jangan pakai jarak manual sebagai jarak sebenarnya.
  useEffect(() => {
    if (!pickupPlace || !destPlace) {
      setRoute(null);
      setAuto({ status: "idle", km: null, minutes: null });
      return;
    }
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

  function placePicked(which, place) {
    if (which === "pickup") {
      setPickup(place.short);
      setPickupPlace(place);
    } else {
      setDest(place.short);
      setDestPlace(place);
    }
  }
  function textPicked(which, text) {
    if (which === "pickup") {
      setPickup(text);
      setPickupPlace(null);
    } else {
      setDest(text);
      setDestPlace(null);
    }
  }

  return (
    <div className="order-nujek">
      <OrderMapPanel
        pickupPlace={pickupPlace}
        destPlace={destPlace}
        route={route}
        pickMode={pickMode}
        onPickMode={setPickMode}
        onPlacePicked={placePicked}
        onTextPicked={textPicked}
        routePill={routePill}
      />
      <div className="sheet order-sheet">
        <h2>Mau ke mana?</h2>
        <p className="sheet-sub">Pilih lokasi tujuan Anda</p>
        <p className="region-label"><span className="inline-icon"><ServiceIcon name="pin" size={18} /></span>Karesidenan Madiun</p>
        <AddressInput label="Titik jemput" value={pickup} onChange={(v) => { setPickup(v); setPickupPlace(null); }} onSelect={(p) => placePicked("pickup", p)} placeholder="Alun-Alun Ponorogo" />
        <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "pickup" ? null : "pickup")}>
          <ServiceIcon name="pin" size={16} /> Pilih dari peta
        </button>
        <button type="button" className="pick-map-btn" onClick={useMyLocation} disabled={locating} style={{ marginLeft: "1rem" }}>
          <ServiceIcon name="target" size={16} /> {locating ? "Mendeteksi lokasi…" : "Pakai lokasi saya"}
        </button>
        <AddressInput label="Tujuan: Mau kemana?" value={dest} onChange={(v) => { setDest(v); setDestPlace(null); }} onSelect={(p) => placePicked("dest", p)} placeholder="Stasiun Madiun" />
        <button type="button" className="pick-map-btn" onClick={() => setPickMode(pickMode === "dest" ? null : "dest")}>
          <ServiceIcon name="pin" size={16} /> Pilih dari peta
        </button>
        <a className="btn btn-ghost" href={osmDirectionsUrl(pickupPlace, destPlace)} target="_blank" rel="noreferrer">Buka Rute di OpenStreetMap ↗</a>

        {fareIsEstimate && (
          <p className="sheet-hint">Tarif di bawah ini memakai jarak contoh {kmText(km)} km, isi jemput &amp; tujuan untuk tarif pasti dari jarak sebenarnya.</p>
        )}

        {/* Tab pill kategori + jarak perkiraan: hanya di halaman order
            (Pesan Cepat). Di Beranda disembunyikan supaya halaman depan
            tidak terlalu panjang. */}
        {showOrderOptions && (
          <div className="field" style={{ marginTop: "1rem" }}>
            <span className="field-label" id="qo-cat-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>Kategori layanan</span>
            <div className="pill-tabs" role="group" aria-labelledby="qo-cat-label">
              {CATEGORIES.map((c) => (
                <button type="button" key={c.id} className="pill-tab" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.label}</button>
              ))}
            </div>
          </div>
        )}
        {showOrderOptions && (
          <div className="field"><label>Jarak perkiraan (km)</label>
            <div className="chips">{DISTANCES.map((d) => (<button type="button" key={d} className={`chip${km === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
            {auto.status === "loading" && <small style={{ color: "#5b6b8c" }}>Menghitung jarak dari rute…</small>}
            {auto.status === "ok" && <small style={{ color: "#274ba7", fontWeight: 600 }}>Jarak dihitung otomatis dari rute: {kmText(auto.km)} km · ±{auto.minutes} menit</small>}
            {auto.status === "failed" && <small style={{ color: "#5b6b8c" }}>Jarak otomatis belum tersedia, isi jemput &amp; tujuan untuk jarak sebenarnya, atau pilih jarak perkiraan di atas.</small>}
            {auto.status === "idle" && <small style={{ color: "#5b6b8c" }}>Jarak perkiraan, isi jemput &amp; tujuan untuk jarak sebenarnya.</small>}
          </div>
        )}
        {/* Baris layanan ala Gojek: ikon + nama + tarif total, satu baris
            penuh lebar per layanan; yang terpilih ditandai penuh. */}
        <div className="svc-list">
          {visibleServices.map((s) => (
            <button key={s.id} type="button" className="svc-row" aria-pressed={s.id === svcId} onClick={() => setSvcId(s.id)}>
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
        {/* Delivery Hemat (Same Day) hanya sampai 15 km — beri tahu sejak
            awal supaya pelanggan tidak memilihnya untuk jarak jauh. */}
        {svcId === "dhemat" && km > 15 && (
          <p className="sheet-hint">Delivery Hemat hanya untuk jarak maks. 15 km. Untuk jarak {kmText(km)} km, pilih Delivery Motor.</p>
        )}
        {svcId === "dhemat" && (
          <p className="sheet-hint">Delivery Hemat: sampai di hari yang sama (6–8 jam), maks. berat paket 5 kg. Harga barang dibayar terpisah saat barang diterima.</p>
        )}
        {(svcId === "tmart" || svcId === "tshop") && (
          <p className="sheet-hint">Nama toko dan daftar belanja diisi di dashboard pemesanan. Harga barang dibayar terpisah saat barang diterima (tunai).</p>
        )}
        <div className="field" style={{ marginTop: "1rem" }}>
          <span className="field-label" id="qo-pay-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>Cara bayar</span>
          <div className="pill-tabs" role="group" aria-labelledby="qo-pay-label">
            {PAYMENTS.map((p) => (
              <button type="button" key={p} className="pill-tab" aria-pressed={pay === p} onClick={() => setPay(p)}>{p}</button>
            ))}
          </div>
        </div>
        <div className="total-box" style={{ marginTop: "1rem" }}>
          <div><p>Total estimasi</p><div className="amt">{svc.comingSoon ? "Segera" : rupiah(total)}</div><p>{svc.name} · {svc.variant} · jarak {kmText(km)} km{ fareIsEstimate ? " (contoh)" : "" } : {svc.comingSoon ? "tarif menyusul, belum bisa dipesan." : "total sudah termasuk seluruh biaya perjalanan."}</p></div>
        </div>
        {svc.comingSoon ? (
          <span className="btn btn-order btn-block" style={{ opacity: 0.55, cursor: "not-allowed" }}>Belum bisa dipesan</span>
        ) : (
          <a className="btn btn-order btn-block" href={DASHBOARD_URL} target="_blank" rel="noreferrer">Pesan sekarang · {svc.name} {svc.variant} · {rupiah(total)}</a>
        )}
        <Link className="btn btn-ghost btn-block" href="/form-pemesanan">Pakai di Form ↓</Link>
      </div>
    </div>
  );
}
