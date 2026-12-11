import Link from "next/link";
import { SERVICES, totalFare, rupiah, APP_FEE, DASHBOARD_URL } from "../lib/fares";
import ServiceIcon from "../components/ServiceIcon";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";
export const metadata = { title: "Layanan | Tinulung" };

// Ikon SVG per layanan (bukan emoji).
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
  tmart: "home",
  tshop: "tag",
  tfood: "food",
};

export default async function Layanan() {
  const lang = await getServerLang();
  const penumpang = SERVICES.filter((s) => s.kind === "Penumpang");
  const delivery = SERVICES.filter((s) => s.kind === "Delivery");
  const belanja = SERVICES.filter((s) => s.kind === "Belanja");
  const food = SERVICES.filter((s) => s.kind === "Makanan");
  const Card = ({ s }) => (
    <div className="svc-row" style={{ cursor: "default" }}>
      <span className="svc-row-icon tint-blue"><ServiceIcon name={SERVICE_ICON[s.id]} size={26} /></span>
      <span className="svc-row-body">
        <span className="svc-row-name">{s.name}</span>
        <span className="svc-row-variant">{t(lang, `home.variant.${s.id}`)}</span>
        <span className="svc-row-desc">{t(lang, `home.desc.${s.id}`)}</span>
        <span className="badge"><span className="dot" /> {s.comingSoon ? t(lang, "home.soon") : t(lang, "home.svcAvailable")}</span>
        <span className="svc-row-meta">{t(lang, `home.meta.${s.id}`)}</span>
      </span>
      <span className="svc-row-price">
        {s.comingSoon ? <small>{t(lang, "home.farePending")}</small> : <>{rupiah(totalFare(s, 5) + APP_FEE)}<small>{t(lang, "home.svcExample")}</small></>}
      </span>
      {s.comingSoon ? (
        <span className="btn" style={{ opacity: 0.55, cursor: "not-allowed" }}>{t(lang, "home.svcNotBookable")}</span>
      ) : (
        <a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">{t(lang, "home.svcBook")}</a>
      )}
    </div>
  );
  return (
    <>
      <h1>{t(lang, "home.servicesTitle")}</h1>
      <p className="lead">{t(lang, "home.servicesLead")}</p>
      {/* Sub-nav pill ala halaman layanan Gojek: lompat ke kelompok layanan. */}
      <nav className="pill-tabs" aria-label={t(lang, "home.servicesGroupLabel")} style={{ marginBottom: "1.5rem" }}>
        <a className="pill-tab active" href="#penumpang">{t(lang, "home.tabPassenger")}</a>
        <a className="pill-tab" href="#delivery">{t(lang, "home.tabDelivery")}</a>
        <a className="pill-tab" href="#belanja">{t(lang, "home.tabShopping")}</a>
        <a className="pill-tab" href="#makanan">{t(lang, "home.tabFood")}</a>
      </nav>
      <h2 id="penumpang">{t(lang, "home.secPassenger")}</h2>
      <div className="svc-list">{penumpang.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2 id="delivery">{t(lang, "home.secDelivery")}</h2>
      <div className="svc-list">{delivery.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2 id="belanja">{t(lang, "home.secShopping")}</h2>
      <div className="svc-list">{belanja.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2 id="makanan">{t(lang, "home.secFood")}</h2>
      <div className="svc-list">{food.map((s) => <Card key={s.id} s={s} />)}</div>
      <p>{t(lang, "home.svcAvailNote")}</p>
      <p>{t(lang, "home.svcDeliveryNote")}</p>
      <p><Link className="btn" href="/pesan-cepat">{t(lang, "home.bookNow")}</Link></p>
    </>
  );
}
