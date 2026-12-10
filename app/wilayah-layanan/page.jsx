import { REGIONS } from "../lib/fares";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";
export const metadata = { title: "Wilayah Layanan — Tinulung" };
export default async function Wilayah() {
  const lang = await getServerLang();
  return (
    <>
      <h1>{t(lang, "home.regionTitle")}</h1>
      <p className="lead">{t(lang, "home.regionLead")}</p>
      <div className="grid grid-3">
        {REGIONS.map((r) => (
          <div className="card" key={r.name}>
            <span className="badge">{r.code}</span>
            <h3 style={{ marginTop: "0.5rem" }}>{r.name}</h3>
            <p>{r.desc}</p>
          </div>
        ))}
      </div>
    </>
  );
}
