import Calculator from "../components/Calculator";
import { PastelServiceIcon } from "../components/ServiceIcon";

import { SERVICES_PUBLIC, rupiah } from "../lib/services-public";
import { exampleFareTotalsMulti } from "../lib/tinulung-fare";

import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";
import PublicPageHead from "../components/PublicPageHead";

// Katalog publik tanpa rumus tarif (temuan audit 8); tabel contoh
// 5/10 km dihitung server dari tarif DB yang berlaku.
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
export const metadata = { title: "Kalkulator Tarif — Tinulung" };
export default async function KalkulatorTarif() {
  const lang = await getServerLang();
  const [totals5, totals10] = await exampleFareTotalsMulti(
    SERVICES.map((s) => s.id), [5, 10],
  );
  return (
    <div className="wz-page">
      <PublicPageHead title={t(lang, "home.calcTitle")} />
      <p className="lead">{t(lang, "home.calcLead")}</p>
      <Calculator />
      <h2 className="ui-section-title">{t(lang, "home.fareTableTitle")}</h2>
      <div className="card ui-card fare-table-wrap wz-fare-wrap" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>{t(lang, "home.fareColService")}</th><th>{t(lang, "home.fareColStatus")}</th><th>5 km</th><th>10 km</th></tr></thead>
          <tbody>
            {SERVICES.map((s) => (
              <tr key={s.id} className={s.comingSoon ? "svc-coming-soon" : undefined} aria-disabled={s.comingSoon || undefined}><td><strong>{s.name}</strong><br /><span className="wz-muted" style={{ fontSize: "0.85rem" }}>{t(lang, `home.variant.${s.id}`)}</span></td><td><span className="badge"><span className="dot" /> {s.comingSoon ? t(lang, "home.soon") : t(lang, "home.calcAvailable")}</span></td><td><strong>{s.comingSoon || totals5.get(s.id) == null ? <span className="wz-fare-pending">{t(lang, "home.farePending")}</span> : rupiah(totals5.get(s.id))}</strong></td><td><strong>{s.comingSoon || totals10.get(s.id) == null ? <span className="wz-fare-pending">{t(lang, "home.farePending")}</span> : rupiah(totals10.get(s.id))}</strong></td></tr>
            ))}
          </tbody>
        </table>
        <p className="wz-note">{t(lang, "home.fareNote")}</p>
      </div>
      {/* Kartu per layanan untuk HP: tabel di atas disembunyikan di layar
          kecil supaya tidak ada kolom yang terpotong di tepi layar. */}
      <div className="fare-cards wz-fare-cards">
        {SERVICES.map((s) => (
          <div className={`card ui-card fare-card wz-fare-card${s.comingSoon ? " svc-coming-soon" : ""}`} key={s.id} aria-disabled={s.comingSoon || undefined}>
            <div className="fare-card-head wz-fare-card-head">
              <PastelServiceIcon name={SERVICE_ICON[s.id]} tone={SERVICE_TONE[s.id] || "blue"} size={24} />
              <div className="wz-fare-name"><strong>{s.name}</strong><br /><span className="wz-muted" style={{ fontSize: "0.85rem" }}>{t(lang, `home.variant.${s.id}`)}</span></div>
              <span className="badge"><span className="dot" /> {s.comingSoon ? t(lang, "home.soon") : t(lang, "home.calcAvailable")}</span>
            </div>
            <div className="fare-card-prices">
              <div><span>{t(lang, "home.fareExample5")}</span><strong>{s.comingSoon || totals5.get(s.id) == null ? t(lang, "home.farePending") : rupiah(totals5.get(s.id))}</strong></div>
              <div><span>{t(lang, "home.fareExample10")}</span><strong>{s.comingSoon || totals10.get(s.id) == null ? t(lang, "home.farePending") : rupiah(totals10.get(s.id))}</strong></div>
            </div>
          </div>
        ))}
        <p className="wz-note">{t(lang, "home.fareNoteCards")}</p>
      </div>
    </div>
  );
}
