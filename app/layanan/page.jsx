import Link from "next/link";
import { SERVICES_PUBLIC, rupiah } from "../lib/services-public";
import { exampleFareTotals } from "../lib/tinulung-fare";

import ServiceIcon, { PastelServiceIcon } from "../components/ServiceIcon";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";
import PublicPageHead from "../components/PublicPageHead";

// Katalog publik tanpa rumus tarif (temuan audit 8); tier Hemat
// turunan tidak tampil sebagai kartu (tampilan sama seperti
// sebelumnya). Harga contoh 5 km dihitung server dari tarif DB.
const SERVICES = SERVICES_PUBLIC.filter((s) => !s.tierOnly);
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
  tmart: "store",
  tshop: "bag",
  tfood: "food",
};

// Tone ubin pastel per layanan (sama seperti QuickOrder/Beranda).
const SERVICE_TONE = {
  motor: "blue", bike_comfort: "blue", hemat: "sky", xl: "sky",
  dmotor: "violet", dmobil: "violet", dhemat: "violet", dpickup: "violet",
  dbox: "violet", dvan: "violet", dcde: "violet", dcdd: "violet",
  dfuso: "violet", tmart: "teal", tshop: "pink", tfood: "peach",
};

// Layanan -> kelompok ubin wizard /pesan-cepat (sama seperti
// TILE_GROUPS QuickOrder). Tombol "Pesan" per layanan membawa
// kelompok + varian persis (?service=&svc=) ke wizard yang sama
// dengan CTA bawah — bukan domain lain tanpa pilihan.
const TILE_GROUP = {
  motor: "motor", bike_comfort: "motor",
  hemat: "hemat", xl: "hemat",
  dmotor: "dmotor", dmobil: "dmotor", dhemat: "dmotor",
  dpickup: "dmotor", dbox: "dmotor", dvan: "dmotor",
  dcde: "dmotor", dcdd: "dmotor", dfuso: "dmotor",
  tmart: "tmart", tshop: "tshop", tfood: "tfood",
};

export default async function Layanan() {
  const lang = await getServerLang();
  const exampleTotals = await exampleFareTotals(SERVICES.map((s) => s.id), 5);
  const penumpang = SERVICES.filter((s) => s.kind === "Penumpang");
  const delivery = SERVICES.filter((s) => s.kind === "Delivery");
  const belanja = SERVICES.filter((s) => s.kind === "Belanja");
  const food = SERVICES.filter((s) => s.kind === "Makanan");
  const Card = ({ s }) => (
    <div className={`svc-row${s.comingSoon ? " svc-coming-soon" : ""}`} style={{ cursor: "default" }} aria-disabled={s.comingSoon || undefined} aria-label={s.comingSoon ? `${s.name} — ${t(lang, "home.soon")}` : undefined}>
      <PastelServiceIcon name={SERVICE_ICON[s.id]} tone={SERVICE_TONE[s.id] || "blue"} size={24} />
      <span className="svc-row-body">
        <span className="svc-row-head">
          <span className="svc-row-name">{s.name} <span className="svc-row-variant">· {t(lang, `home.variant.${s.id}`)}</span></span>
          <span className="badge"><span className="dot" />{s.comingSoon ? t(lang, "home.soon") : t(lang, "home.svcAvailable")}</span>
        </span>
        <span className="svc-row-desc">{t(lang, `home.desc.${s.id}`)} · {t(lang, `home.meta.${s.id}`)}</span>
      </span>
      <span className="svc-row-side">
        <span className="svc-row-price">
          {s.comingSoon || exampleTotals.get(s.id) == null ? <small>{t(lang, "home.farePending")}</small> : <>{rupiah(exampleTotals.get(s.id))}<small>{t(lang, "home.svcExample")}</small></>}
        </span>
        {s.comingSoon ? (
          <span className="wz-book-btn wz-book-btn--off" aria-disabled="true">{t(lang, "home.svcNotBookable")}</span>
        ) : (
          <Link className="wz-book-btn" href={s.id === "tfood" ? "/t-food" : s.kind === "Delivery" ? `/t-delivere?svc=${s.id}` : s.kind === "Penumpang" ? `/t-bike?svc=${s.id}` : `/pesan-cepat?service=${TILE_GROUP[s.id] || "motor"}&svc=${s.id}`}>{t(lang, "home.svcBook")}</Link>
        )}
      </span>
    </div>
  );
  return (
    <div className="wz-page svc-page">
      <PublicPageHead title={t(lang, "home.servicesTitle")} />
      <p className="lead">{t(lang, "home.servicesLead")}</p>
      {/* Sub-nav pill ala halaman layanan Gojek: lompat ke kelompok layanan. */}
      <nav className="pill-tabs wz-cat-tabs" aria-label={t(lang, "home.servicesGroupLabel")}>
        <a className="pill-tab ui-chip ui-chip--on" href="#penumpang">{t(lang, "home.tabPassenger")}</a>
        <a className="pill-tab ui-chip" href="#delivery">{t(lang, "home.tabDelivery")}</a>
        <a className="pill-tab ui-chip" href="#belanja">{t(lang, "home.tabShopping")}</a>
        <a className="pill-tab ui-chip" href="#makanan">{t(lang, "home.tabFood")}</a>
      </nav>
      <h2 className="ui-section-title" id="penumpang">{t(lang, "home.secPassenger")}</h2>
      <div className="svc-list wz-svc-list">{penumpang.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2 className="ui-section-title" id="delivery">{t(lang, "home.secDelivery")}</h2>
      <div className="svc-list wz-svc-list">{delivery.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2 className="ui-section-title" id="belanja">{t(lang, "home.secShopping")}</h2>
      <div className="svc-list wz-svc-list">{belanja.map((s) => <Card key={s.id} s={s} />)}</div>
      <h2 className="ui-section-title" id="makanan">{t(lang, "home.secFood")}</h2>
      <div className="svc-list wz-svc-list">{food.map((s) => <Card key={s.id} s={s} />)}</div>
      <p className="wz-note">{t(lang, "home.svcAvailNote")}</p>
      <p className="wz-note">{t(lang, "home.svcDeliveryNote")}</p>
      <Link className="ui-cta" href="/pesan-cepat">
        <span className="ui-cta-main"><span className="ui-cta-label">{t(lang, "home.bookNow")}</span></span>
        <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
      </Link>
    </div>
  );
}
