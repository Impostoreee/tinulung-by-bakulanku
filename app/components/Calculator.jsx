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
  tmart: "tmart", tshop: "tshop",
};

export default function Calculator() {
  const { t } = useLanguage();
  const [svcId, setSvcId] = useState("hemat");
  const [km, setKm] = useState(5);
  const svc = SERVICES.find((s) => s.id === svcId);
  const total = totalFare(svc, km);
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{t("home.calcHeading")}</h2>
      <p>{t("home.calcIntro")}</p>
      <div className="svc-row calc-picker">
        {SERVICES.map((s) => (
          <button key={s.id} className={`svc-chip${s.id === svcId ? " active" : ""}`} onClick={() => setSvcId(s.id)}>
            <span className="nm">{s.name}</span>
            <span style={{ display: "block", fontSize: "0.9rem", color: "#274ba7", fontWeight: 700 }}>{t(`home.variant.${s.id}`)}</span>
            <span className="badge"><span className="dot" /> {s.comingSoon ? t("home.soon") : t("home.calcAvailable")}</span>
            <span style={{ display: "block", fontSize: "0.85rem", color: "#5b6b8c", marginTop: "0.25rem" }}>{t(`home.meta.${s.id}`)}</span>
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: "1rem" }}><label>{t("home.calcDistance").replace("{km}", String(km))}</label>
        <input type="range" min="1" max="35" value={km} onChange={(e) => setKm(Number(e.target.value))} style={{ width: "100%" }} />
        <div className="chips">{DISTANCES.map((d) => (<button key={d} className={`chip${km === d ? " active" : ""}`} onClick={() => setKm(d)}>{d} km</button>))}</div>
      </div>
      <p style={{ fontSize: "0.9rem" }}>{t("home.calcDistanceNote")}</p>
      <div className="total-box">
        <div><p>{t("home.calcTotalLabel")}</p><div className="amt">{svc.comingSoon ? t("home.soon") : rupiah(total + APP_FEE)}</div><p>{t("home.calcTotalMeta").replace("{name}", svc.name).replace("{variant}", t(`home.variant.${svc.id}`)).replace("{km}", String(km))}{svc.comingSoon ? t("home.calcFarePendingSuffix") : ""}</p></div>
      </div>
      <div style={{ marginTop: "1rem" }}>{svc.comingSoon ? <Link className="btn" href="/layanan">{t("home.calcSeeServices")} →</Link> : <Link className="btn" href={`/pesan-cepat?service=${TILE_GROUP[svc.id] || "motor"}`}>{t("home.calcBook")} →</Link>}</div>
    </div>
  );
}
