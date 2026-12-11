"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SERVICES, totalFare, rupiah, APP_FEE } from "../lib/fares";
import { routeBetween, locateMe } from "../lib/tomtom";
import OrderMapPanel from "./OrderMapPanel";
import AddressInput from "./AddressInput";
import ServiceIcon, { PastelServiceIcon } from "./ServiceIcon";
import { getBalance, setBalance, getOrders, writeJSON, addMutation, getSession } from "../lib/dashboard";
import { fetchSavedPlaces } from "./savedPlaces";
import { useLeaveGuard } from "../lib/leave-guard";
import { useLanguage } from "./LanguageProvider";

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
  dpickup: "truck",
  dbox: "box",
  dvan: "truck",
  dcde: "truck",
  dcdd: "truck",
  dfuso: "truck",
  tmart: "store",
  tshop: "bag",
  tfood: "food",
};
const DISTANCES = [2, 5, 10, 20];
// Tone ubin pastel per layanan (sama seperti QuickOrder/Beranda).
const SERVICE_TONE = {
  motor: "blue", bike_comfort: "blue", hemat: "sky", xl: "sky",
  dmotor: "violet", dmobil: "violet", dhemat: "violet", dpickup: "violet",
  dbox: "violet", dvan: "violet", dcde: "violet", dcdd: "violet",
  dfuso: "violet", tmart: "teal", tshop: "pink", tfood: "peach",
};

function kmText(km) {
  return String(km).replace(".", ",");
}

// Form pemesanan dashboard, sheet ala dashboard Nujek: peta
// TomTom full-width di atas, sheet "Mau ke mana?" di bawah.
// BERBEDA dari Nujek: pilihan pemesanan (kategori, layanan, tarif,
// tombol "Pesan sekarang") TAMPIL SEJAK AWAL dengan jarak contoh 5 km —
// jangan sembunyikan di balik tujuan, supaya halaman tidak terlihat
// kosong/rusak. Setelah jemput & tujuan terisi, jarak dihitung otomatis
// dari rute TomTom dan peta berpindah ke rute. Bayar Saldo/Tunai/QRIS,
// total tampil langsung, tanpa harga /km. T-Food belum bisa dipesan
// (comingSoon). Saldo dipotong dari dompet dashboard lokal.
function DashboardOrderFormInner() {
  const router = useRouter();
  // Layanan dari ubin /dashboard (?service=<id>, id yang sama dengan
  // SERVICES di fares.js). Key tidak dikenal / tidak ada -> "motor".
  const searchParams = useSearchParams();
  const requestedService = searchParams.get("service");
  const preselectedService = SERVICES.some((s) => s.id === requestedService)
    ? requestedService
    : "motor";
  const { lang, t } = useLanguage();
  const locale = lang === "en" ? "en-GB" : "id-ID";
  // Label cara bayar yang tampil (nilai state tetap kanonis Indonesia).
  const payLabel = (m) => (m === "Saldo" ? t("order.payBalanceShort") : m === "Tunai" ? t("order.payCash") : m);
  const catLabel = (c) => (c.id === "all" ? t("order.catAll") : c.id === "penumpang" ? t("order.catPassenger") : c.id === "delivery" ? t("order.catDelivery") : c.id === "belanja" ? t("order.catShopping") : t("order.catFood"));
  const [serviceId, setServiceId] = useState(preselectedService);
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
  // Alamat tersimpan untuk saran jemput/tujuan (hanya bila ada sesi),
  // pola yang sama dengan wizard QuickOrder (ITEM 13, 11 Des 2026).
  const [savedPlaces, setSavedPlaces] = useState([]);

  // Pengaman keluar halaman saat order sedang dikirim (pola Ayo-Jek:
  // jangan sampai pelanggan pergi / menekan kembali tanpa sadar saat
  // pemesanan berjalan dan order terkirim dua kali).
  useLeaveGuard(sending, t("order.dashLeaveGuard"));

  // Muat alamat tersimpan sekali saat form dibuka — HANYA bila ada
  // sesi lokal (sama seperti QuickOrder). Tanpa sesi/tamu: tidak ada
  // pemanggilan API sama sekali dan tidak ada saran tersimpan.
  // Gagal/503/401: diam saja, saran TomTom tetap jalan. Hanya tempat
  // yang punya koordinat yang ditawarkan (tanpa lat/lng, kolom tidak
  // bisa dipetakan). Saran tampil di atas saran TomTom via props
  // `saved` AddressInput; ketuk mengisi kolom + koordinatnya.
  useEffect(() => {
    if (!getSession()) return;
    let cancelled = false;
    fetchSavedPlaces().then((r) => {
      if (cancelled) return;
      if (r.status === "ok") {
        setSavedPlaces(
          r.places.filter((p) => typeof p.lat === "number" && typeof p.lng === "number")
        );
      }
      // Gagal/503/401: diam saja, saran TomTom tetap jalan.
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bila ?service= berubah selagi form terpasang (navigasi klien ke
  // /dashboard/pesan?service=... yang lain), ikuti layanan yang
  // diminta. Pilihan manual pengguna tidak ditimpa: efek ini hanya
  // jalan saat nilai param berubah.
  useEffect(() => {
    setServiceId(preselectedService);
  }, [preselectedService]);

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
  // Total yang dipakai form ini (tampil + cek saldo lokal + catatan
  // order lokal) SUDAH termasuk biaya jasa aplikasi (Rp2.000 flat,
  // keputusan Andrea 11 Des 2026) — sama seperti total_fare server.
  const rideFare = totalFare(service, km);
  const total = rideFare == null ? null : rideFare + APP_FEE;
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

  // Jarak otomatis dari rute jalan (TomTom) begitu jemput &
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
    if (service.comingSoon || total == null) { setMsg(t("order.dashErrSoon")); return; }
    if (!jemput || !tujuan) { setMsg(t("order.dashErrAddress")); return; }
    if (!km || km < 1 || km > 100) { setMsg(t("order.dashErrDistance")); return; }
    // Batas layanan baru: Delivery Hemat maks 15 km & maks 5 kg;
    // T-Mart/T-Shop wajib nama toko + daftar belanja.
    if (serviceId === "dhemat") {
      if (km > 15) { setMsg(t("order.valDhematDistance")); return; }
      const w = Number(weightKg);
      if (!weightKg || !Number.isFinite(w) || w <= 0) { setMsg(t("order.valDhematWeight")); return; }
      if (w > 5) { setMsg(t("order.valDhematWeightMax")); return; }
    }
    if (serviceId === "tmart" || serviceId === "tshop") {
      if (!storeName.trim()) { setMsg(t("order.valStore")); return; }
      if (!shoppingList.trim()) { setMsg(t("order.valList")); return; }
    }
    const balance = getBalance();
    if (pay === "Saldo" && balance < total) {
      setMsg(t("order.dashErrBalance").replace("{balance}", `Rp${balance.toLocaleString(locale)}`));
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
      <form onSubmit={submit} className="sheet order-sheet ui-sheet wz-dash">
        <div className="ui-handle" aria-hidden="true" />
        <h2 className="ui-screen-title">{t("order.dashTitle")}</h2>
        <p className="sheet-sub">{t("order.dashSub")}</p>
        <p className="region-label ui-chip"><span className="inline-icon"><ServiceIcon name="pin" size={16} /></span>Karesidenan Madiun</p>
        <div className="ui-route-card wz-dash-route">
        <div className="wz-route-row wz-route-row--from">
        <AddressInput label={t("order.dashPickupLabel")} value={jemput} onChange={(v) => { setJemput(v); setJemputPlace(null); }} onSelect={(p) => placePicked("pickup", p)} placeholder={t("order.dashPickupPlaceholder")}
          saved={savedPlaces} onSavedSelect={(p) => placePicked("pickup", { label: p.address, short: p.address, lat: p.lat, lon: p.lng })} />
        <div className="wz-route-actions">
          <button type="button" className="pick-map-btn wz-mini-btn" onClick={() => setPickMode(pickMode === "pickup" ? null : "pickup")}>
            <ServiceIcon name="pin" size={16} /> {t("order.pickFromMap")}
          </button>
          <button type="button" className="pick-map-btn wz-mini-btn" onClick={useMyLocation} disabled={locating}>
            <ServiceIcon name="target" size={16} /> {locating ? t("order.locating") : t("order.useMyLocation")}
          </button>
        </div>
        </div>
        <div className="wz-route-row wz-route-row--to">
        <AddressInput label={t("order.dashDestLabel")} value={tujuan} onChange={(v) => { setTujuan(v); setTujuanPlace(null); }} onSelect={(p) => placePicked("dest", p)} placeholder={t("order.dashDestPlaceholder")}
          saved={savedPlaces} onSavedSelect={(p) => placePicked("dest", { label: p.address, short: p.address, lat: p.lat, lon: p.lng })} />
        <div className="wz-route-actions">
          <button type="button" className="pick-map-btn wz-mini-btn" onClick={() => setPickMode(pickMode === "dest" ? null : "dest")}>
            <ServiceIcon name="pin" size={16} /> {t("order.pickFromMap")}
          </button>
        </div>
        </div>
        </div>

        {fareIsEstimate && (
          <p className="sheet-hint">{t("order.dashFareHint").replace("{km}", kmText(km))}</p>
        )}

        {/* Tab pill ala sub-nav Gojek: menggantikan <select> native. */}
        <div className="field" style={{ marginTop: "1rem" }}>
          <span className="field-label" id="do-cat-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>{t("order.categoryLabel")}</span>
          <div className="pill-tabs wz-cat-tabs" role="group" aria-labelledby="do-cat-label">
            {CATEGORIES.map((c) => (
              <button type="button" key={c.id} className={`pill-tab ui-chip${category === c.id ? " ui-chip--on" : ""}`} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{catLabel(c)}</button>
            ))}
          </div>
        </div>
        <div className="field"><label>{t("order.estDistance")}</label>
          <div className="chips wz-chips">{DISTANCES.map((d) => (<button type="button" key={d} className={`chip ui-chip${km === d ? " active ui-chip--on" : ""}`} aria-pressed={km === d} onClick={() => setKm(d)}>{d} km</button>))}</div>
          {auto.status === "loading" && <small className="wz-muted">{t("order.calcRoute")}</small>}
          {auto.status === "ok" && <small style={{ color: "var(--blue1)", fontWeight: 700 }}>{t("order.dashAutoOk").replace("{km}", kmText(auto.km)).replace("{minutes}", String(auto.minutes))}</small>}
          {auto.status === "failed" && <small className="wz-muted">{t("order.dashAutoFailed")}</small>}
          {auto.status === "idle" && <small className="wz-muted">{t("order.dashAutoIdle")}</small>}
        </div>
        {/* Baris layanan ala Gojek: ikon + nama + tarif total, satu baris
            penuh lebar per layanan; yang terpilih ditandai penuh. */}
        <div className="svc-list wz-svc-list">
          {visibleServices.map((s) => (
            <button key={s.id} type="button" className="svc-row" aria-pressed={s.id === serviceId} onClick={() => setServiceId(s.id)}>
              <PastelServiceIcon name={SERVICE_ICON[s.id]} tone={SERVICE_TONE[s.id] || "blue"} size={24} />
              <span className="svc-row-body">
                <span className="svc-row-name">{s.name}</span>
                <span className="svc-row-variant">{t(`home.variant.${s.id}`)}</span>
                <span className="badge"><span className="dot" /> {s.comingSoon ? t("home.soon") : t("home.calcAvailable")}</span>
              </span>
              <span className="svc-row-price">{s.comingSoon ? <small>{t("order.farePending")}</small> : rupiah(totalFare(s, km) + APP_FEE)}</span>
              <span className="svc-row-chev"><ServiceIcon name="chevron" size={22} /></span>
            </button>
          ))}
        </div>
        <div className="field"><label>{t("order.dashNoteLabel")}</label><input value={catatan} onChange={(e) => setCatatan(e.target.value)} /></div>
        {/* Kolom layanan baru: berat paket (Delivery Hemat) dan
            toko + daftar belanja + perkiraan harga barang (T-Mart/T-Shop).
            Harga barang dibayar terpisah saat barang diterima (tunai). */}
        {serviceId === "dhemat" && (
          <div className="field"><label>{t("order.weightLabel")}</label><input type="number" min="0.1" step="0.1" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder={t("order.weightPlaceholder")} inputMode="decimal" /><small className="wz-muted">{t("order.dashDhematNote")}</small></div>
        )}
        {(serviceId === "tmart" || serviceId === "tshop") && (
          <>
            <div className="field"><label>{t("order.storeLabel")}</label><input value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder={serviceId === "tmart" ? t("order.storePlaceholderMart") : t("order.storePlaceholderShop")} /></div>
            <div className="field"><label>{t("order.listLabel")}</label><textarea rows={3} value={shoppingList} onChange={(e) => setShoppingList(e.target.value)} placeholder={t("order.listPlaceholder")} /></div>
            <div className="field"><label>{t("order.goodsLabel")}</label><input type="number" min="0" value={goodsEstimate} onChange={(e) => setGoodsEstimate(e.target.value)} placeholder={t("order.goodsPlaceholder")} inputMode="numeric" /><small className="wz-muted">{t("order.goodsNote")}</small></div>
          </>
        )}
        <div className="field">
          <span className="field-label" id="do-pay-label" style={{ fontWeight: 600, fontSize: "0.9rem" }}>{t("order.payLabel")}</span>
          <div className="pill-tabs wz-cat-tabs" role="group" aria-labelledby="do-pay-label">
            {PAYMENTS.map((m) => (
              <button type="button" key={m} className={`pill-tab ui-chip${pay === m ? " ui-chip--on" : ""}`} aria-pressed={pay === m} onClick={() => setPay(m)}>{payLabel(m)}</button>
            ))}
          </div>
          {pay === "Saldo" && <small className="wz-muted">{t("order.dashBalance").replace("{amount}", rupiah(getBalance()))}</small>}
        </div>
        <p className="wz-total"><span className="wz-total-amt">Total: {total == null ? t("order.dashTotalSoon") : rupiah(total)}</span> <span className="wz-total-meta">· {service.name} {t(`home.variant.${service.id}`)} · {t("home.distanceKm").replace("{km}", kmText(km))}{ fareIsEstimate ? t("order.dashTotalSample") : "" }</span></p>
        <button className="ui-cta wz-cta" type="submit" disabled={service.comingSoon || sending}>
          <span className="ui-cta-main"><span className="ui-cta-label">{sending ? t("order.dashSending") : service.comingSoon ? t("order.dashNotBookable") : t("order.dashSubmit").replace("{service}", service.name).replace("{variant}", t(`home.variant.${service.id}`)).replace("{total}", rupiah(total))}</span></span>
          <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
        </button>
        {msg && <p className="wz-msg" role="alert">{msg}</p>}
      </form>
    </div>
  );
}

// useSearchParams di komponen dalam butuh Suspense boundary (Next.js
// App Router) — boundary ditaruh di sini supaya semua pemakai form
// (/dashboard dan /dashboard/pesan) aman tanpa mengubah halaman lain.
export default function DashboardOrderForm() {
  return (
    <Suspense fallback={null}>
      <DashboardOrderFormInner />
    </Suspense>
  );
}
