import { REGIONS } from "../lib/services-public";
import ServiceIcon from "../components/ServiceIcon";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";
import PublicPageHead from "../components/PublicPageHead";
export const metadata = { title: "Wilayah Layanan — Tinulung" };

// Tone ubin pastel bergilir per wilayah (dekoratif, pola referensi).
const REGION_TONES = ["blue", "sky", "violet", "peach", "teal", "pink"];

export default async function Wilayah() {
  const lang = await getServerLang();
  return (
    <div className="wz-page">
      <PublicPageHead title={t(lang, "home.regionTitle")} />
      <p className="lead">{t(lang, "home.regionLead")}</p>
      <div className="ui-card ui-card--flush wz-region-card">
        <div className="ui-list">
          {REGIONS.map((r, i) => (
            <div className="ui-row wz-region-row" key={r.name}>
              <span className={`ui-tile ui-tile--${REGION_TONES[i % REGION_TONES.length]}`} aria-hidden="true">
                <ServiceIcon name="pin" size={22} />
              </span>
              <span className="ui-row-main">
                <span className="ui-row-title">{r.name}</span>
                <span className="ui-row-sub">{r.desc}</span>
              </span>
              <span className="ui-ribbon ui-ribbon--soft">{r.code}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
