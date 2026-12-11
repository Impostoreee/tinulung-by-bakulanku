"use client";
import { useState } from "react";
import Link from "next/link";
import { SERVICES, totalFare, rupiah, APP_FEE } from "../lib/fares";
import { useLanguage } from "./LanguageProvider";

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
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{t("home.calcHeading")}</h2>
      <p>{t("home.calcIntro")}</p>
      <div className="svc-row calc-picker">
        {SERVICES.map((s) => (
          <button key={s.id} className={`svc-chip${s.id === svcId ? " active" : ""}`} onClick={() => pickService(s)}>
            <span className="nm">{s.name}</span>
            <span style={{ display: "block", fontSize: "0.9rem", color: "#274ba7", fontWeight: 700 }}>{t(`home.variant.${s.id}`)}</span>
            <span className="badge"><span className="dot" /> {s.comingSoon ? t("home.soon") : t("home.calcAvailable")}</span>
            <span style={{ display: "block", fontSize: "0.85rem", color: "#5b6b8c", marginTop: "0.25rem" }}>{t(`home.meta.${s.id}`)}</span>
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: "1rem" }}><label>{t("home.calcDistance").replace("{km}", String(effKm))}</label>
        <input type="range" min="1" max={sliderMax} value={effKm} onChange={(e) => setKm(Math.min(Number(e.target.value), sliderMax))} style={{ width: "100%" }} />
        <div className="chips">{DISTANCES.filter((d) => d <= sliderMax).map((d) => (<button key={d} className={`chip${effKm === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
        {svc.maxDistanceKm != null && svc.maxDistanceKm < 35 && (
          <p style={{ fontSize: "0.9rem", marginTop: "0.5rem" }}>{t("home.calcMaxDistance").replace("{max}", String(svc.maxDistanceKm))}</p>
        )}
      </div>
      <p style={{ fontSize: "0.9rem" }}>{t("home.calcDistanceNote")}</p>
      <div className="total-box">
        <div><p>{t("home.calcTotalLabel")}</p><div className="amt">{svc.comingSoon ? t("home.soon") : rupiah(total + APP_FEE)}</div><p>{t("home.calcTotalMeta").replace("{name}", svc.name).replace("{variant}", t(`home.variant.${svc.id}`)).replace("{km}", String(effKm))}{svc.comingSoon ? t("home.calcFarePendingSuffix") : ""}</p></div>
      </div>
      <div style={{ marginTop: "1rem" }}>{svc.comingSoon ? <Link className="btn" href="/layanan">{t("home.calcSeeServices")} →</Link> : <Link className="btn" href={`/pesan-cepat?service=${TILE_GROUP[svc.id] || "motor"}`}>{t("home.calcBook")} →</Link>}</div>
    </div>
  );
}
