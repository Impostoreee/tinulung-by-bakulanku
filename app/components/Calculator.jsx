"use client";
import { useState } from "react";
import Link from "next/link";
import { SERVICES_PUBLIC, rupiah } from "../lib/services-public";
import { useFareQuotes, quoteKey } from "../lib/fare-quote-client";

import { useLanguage } from "./LanguageProvider";
import ServiceIcon, { PastelServiceIcon } from "./ServiceIcon";

// Katalog publik tanpa rumus tarif (temuan audit 8); tier Hemat
// turunan tidak tampil sebagai ubin kalkulator (tampilan sama
// seperti sebelumnya). Total dari fare-quote server.
const SERVICES = SERVICES_PUBLIC.filter((s) => !s.tierOnly);

// Ikon + tone ubin pastel per layanan (sama seperti QuickOrder).
const SERVICE_ICON = {
  motor: "motor", bike_comfort: "motor", hemat: "car", xl: "car",
  dmotor: "box", dmobil: "box", dhemat: "box", dpickup: "truck",
  dbox: "box", dvan: "truck", dcde: "truck", dcdd: "truck",
  dfuso: "truck", tmart: "store", tshop: "bag", tfood: "food",
};
const SERVICE_TONE = {
  motor: "blue", bike_comfort: "blue", hemat: "sky", xl: "sky",
  dmotor: "violet", dmobil: "violet", dhemat: "violet", dpickup: "violet",
  dbox: "violet", dvan: "violet", dcde: "violet", dcdd: "violet",
  dfuso: "violet", tmart: "teal", tshop: "pink", tfood: "peach",
};

const DISTANCES = [2, 5, 10, 20, 35, 50, 100, 200, 300, 500];

// Layanan kalkulator → kelompok ubin /pesan-cepat (sama seperti TILE_GROUPS
// di QuickOrder): varian layanan dibuka di kelompok ubinnya.
const TILE_GROUP = {
  motor: "motor", bike_comfort: "motor",
  hemat: "hemat", xl: "hemat",
  dmotor: "dmotor", dmobil: "dmotor", dhemat: "dmotor",
  dpickup: "dmotor", dbox: "dmotor", dvan: "dmotor",
  dcde: "dmotor", dcdd: "dmotor", dfuso: "dmotor",
  tmart: "tmart", tshop: "tshop", tfood: "tfood",
};

export default function Calculator() {
  const { t } = useLanguage();
  const [svcId, setSvcId] = useState("hemat");
  const [km, setKm] = useState(5);
  const svc = SERVICES.find((s) => s.id === svcId);
  // Batas jarak layanan (maxDistanceKm katalog publik, ditegakkan
  // server): slider mengikuti batas layanan terpilih apa adanya
  // — T-Bike/T-Car & T-Delivere Motor/Mobil 300 km, T-Delivere
  // besar 500 km, T-Mart/T-Shop/T-Food 100 km, Delivery Hemat
  // 15 km — supaya kalkulator tidak menampilkan tarif yang akan
  // ditolak server, dan jarak jauh yang sah tetap bisa dihitung.
  const sliderMax = svc?.maxDistanceKm ?? 35;
  const effKm = Math.min(km, sliderMax);
  // Total tampil = total fare-quote server untuk layanan + jarak
  // persis ini (termasuk biaya jasa); selama quote jarak ini belum
  // datang tampil placeholder, bukan angka jarak lain.
  const { quotes, error: quoteError } = useFareQuotes([{ service: svcId, km: effKm }]);
  const quote = quotes.get(quoteKey(svcId, effKm));
  const total = quote?.available ? quote.totalWithAppFee : null;
  function pickService(s) {
    setSvcId(s.id);
    setKm((k) => Math.min(k, s.maxDistanceKm ?? 35));
  }
  return (
    <div className="card ui-card wz-calc">
      <h2 className="ui-section-title">{t("home.calcHeading")}</h2>
      <p>{t("home.calcIntro")}</p>
      <div className="svc-row calc-picker wz-calc-picker">
        {SERVICES.map((s) => (
          <button key={s.id} type="button" aria-pressed={s.id === svcId} aria-disabled={s.comingSoon || undefined} disabled={Boolean(s.comingSoon)} className={`svc-chip wz-calc-chip${s.id === svcId ? " active" : ""}${s.comingSoon ? " svc-coming-soon" : ""}`} onClick={() => pickService(s)}>
            <PastelServiceIcon name={SERVICE_ICON[s.id]} tone={SERVICE_TONE[s.id] || "blue"} size={24} />
            <span className="nm">{s.name}</span>
            <span className="wz-calc-variant">{t(`home.variant.${s.id}`)}</span>
            <span className="badge"><span className="dot" /> {s.comingSoon ? t("home.soon") : t("home.calcAvailable")}</span>
            <span className="wz-calc-meta">{t(`home.meta.${s.id}`)}</span>
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: "1rem" }}><label>{t("home.calcDistance").replace("{km}", String(effKm))}</label>
        <input type="range" className="wz-range" min="1" max={sliderMax} step={sliderMax > 100 ? 5 : 1} value={effKm} onChange={(e) => setKm(Math.min(Number(e.target.value), sliderMax))} aria-label={t("home.calcDistance").replace("{km}", String(effKm))} />
        <div className="chips wz-chips">{DISTANCES.filter((d) => d <= sliderMax).map((d) => (<button key={d} type="button" aria-pressed={effKm === d} className={`chip ui-chip${effKm === d ? " active ui-chip--on" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
        {svc.maxDistanceKm != null && (
          <p className="wz-calc-max">{t("home.calcMaxDistance").replace("{max}", String(svc.maxDistanceKm))}</p>
        )}
      </div>
      <p className="wz-note" style={{ marginBottom: "0.9rem" }}>{t("home.calcDistanceNote")}</p>
      <div className="wz-calc-total">
        <div><p>{t("home.calcTotalLabel")}</p><div className="amt">{svc.comingSoon ? t("home.soon") : total != null ? rupiah(total) : quoteError ? t("home.fareQuoteFailed") : t("home.fareQuoteLoading")}</div><p>{t("home.calcTotalMeta").replace("{name}", svc.name).replace("{variant}", t(`home.variant.${svc.id}`)).replace("{km}", String(effKm))}{svc.comingSoon ? t("home.calcFarePendingSuffix") : ""}</p>{svc.id === "tfood" ? <p>{t("home.calcFoodNote")}</p> : (svc.id === "tmart" || svc.id === "tshop") ? <p>{t("home.calcGoodsNote")}</p> : null}</div>
      </div>
      {svc.comingSoon ? (
        <Link className="wz-btn-secondary" href="/layanan">{t("home.calcSeeServices")}</Link>
      ) : (
        <Link className="ui-cta wz-cta" href={`/pesan-cepat?service=${TILE_GROUP[svc.id] || "motor"}&svc=${svc.id}`}>
          <span className="ui-cta-main"><span className="ui-cta-label">{t("home.calcBook")}</span></span>
          <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
        </Link>
      )}
      {!svc.comingSoon && <p className="wz-note">{t("home.calcBookNote")}</p>}
    </div>
  );
}
