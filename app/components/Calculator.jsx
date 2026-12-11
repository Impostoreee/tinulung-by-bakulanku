"use client";
import { useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah, APP_FEE } from "../lib/fares";
import { useLanguage } from "./LanguageProvider";
import ServiceIcon, { PastelServiceIcon } from "./ServiceIcon";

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

const DISTANCES = [2, 5, 10, 20, 35];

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
  // Batas jarak layanan (maxDistanceKm di fares.js, ditegakkan
  // server): slider tidak boleh melewati batas layanan terpilih
  // (mis. Delivery Hemat maks. 15 km) supaya kalkulator tidak
  // menampilkan tarif yang akan ditolak server. Slider umum
  // tetap 1-35 km untuk layanan berbatas lebih jauh.
  const sliderMax = Math.min(35, svc?.maxDistanceKm ?? 35);
  const effKm = Math.min(km, sliderMax);
  const total = totalFare(svc, effKm);
  function pickService(s) {
    setSvcId(s.id);
    setKm((k) => Math.min(k, Math.min(35, s.maxDistanceKm ?? 35)));
  }
  return (
    <div className="card ui-card wz-calc">
      <h2 className="ui-section-title">{t("home.calcHeading")}</h2>
      <p>{t("home.calcIntro")}</p>
      <div className="svc-row calc-picker wz-calc-picker">
        {SERVICES.map((s) => (
          <button key={s.id} type="button" aria-pressed={s.id === svcId} className={`svc-chip wz-calc-chip${s.id === svcId ? " active" : ""}`} onClick={() => pickService(s)}>
            <PastelServiceIcon name={SERVICE_ICON[s.id]} tone={SERVICE_TONE[s.id] || "blue"} size={24} />
            <span className="nm">{s.name}</span>
            <span className="wz-calc-variant">{t(`home.variant.${s.id}`)}</span>
            <span className="badge"><span className="dot" /> {s.comingSoon ? t("home.soon") : t("home.calcAvailable")}</span>
            <span className="wz-calc-meta">{t(`home.meta.${s.id}`)}</span>
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: "1rem" }}><label>{t("home.calcDistance").replace("{km}", String(effKm))}</label>
        <input type="range" className="wz-range" min="1" max={sliderMax} value={effKm} onChange={(e) => setKm(Math.min(Number(e.target.value), sliderMax))} />
        <div className="chips wz-chips">{DISTANCES.filter((d) => d <= sliderMax).map((d) => (<button key={d} type="button" aria-pressed={effKm === d} className={`chip ui-chip${effKm === d ? " active ui-chip--on" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
        {svc.maxDistanceKm != null && svc.maxDistanceKm < 35 && (
          <p className="wz-calc-max">{t("home.calcMaxDistance").replace("{max}", String(svc.maxDistanceKm))}</p>
        )}
      </div>
      <p className="wz-note" style={{ marginBottom: "0.9rem" }}>{t("home.calcDistanceNote")}</p>
      <div className="wz-calc-total">
        <div><p>{t("home.calcTotalLabel")}</p><div className="amt">{svc.comingSoon ? t("home.soon") : rupiah(total + APP_FEE)}</div><p>{t("home.calcTotalMeta").replace("{name}", svc.name).replace("{variant}", t(`home.variant.${svc.id}`)).replace("{km}", String(effKm))}{svc.comingSoon ? t("home.calcFarePendingSuffix") : ""}</p></div>
      </div>
      {svc.comingSoon ? (
        <Link className="wz-btn-secondary" href="/layanan">{t("home.calcSeeServices")}</Link>
      ) : (
        <Link className="ui-cta wz-cta" href={`/pesan-cepat?service=${TILE_GROUP[svc.id] || "motor"}`}>
          <span className="ui-cta-main"><span className="ui-cta-label">{t("home.calcBook")}</span></span>
          <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
        </Link>
      )}
    </div>
  );
}
