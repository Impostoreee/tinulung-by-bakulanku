import { DASHBOARD_URL } from "../lib/services-public";
import ServiceIcon from "../components/ServiceIcon";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";
import PublicPageHead from "../components/PublicPageHead";
export const metadata = { title: "Cara Pesan | Tinulung" };
export default async function CaraPesan() {
  const lang = await getServerLang();
  return (
    <div className="wz-page">
      <PublicPageHead title={t(lang, "home.how5Title")} />
      <p className="lead">{t(lang, "home.how5Lead")}</p>
      {/* Daftar 5 langkah ala Gojek: buka aplikasi, ketik tujuan,
          konfirmasi jemput, pilih bayar, driver datang. Wording sama
          dengan pratinjau gaya Gojek; kartu bernomor pola referensi. */}
      <div className="wz-steps">
        <div className="wz-step"><div><h3>{t(lang, "home.how5s1t")}</h3><p>{t(lang, "home.how5s1b")}</p></div></div>
        <div className="wz-step"><div><h3>{t(lang, "home.how5s2t")}</h3><p>{t(lang, "home.how5s2b")}</p></div></div>
        <div className="wz-step"><div><h3>{t(lang, "home.how5s3t")}</h3><p>{t(lang, "home.how5s3b")}</p></div></div>
        <div className="wz-step"><div><h3>{t(lang, "home.how5s4t")}</h3><p>{t(lang, "home.how5s4b")}</p></div></div>
        <div className="wz-step"><div><h3>{t(lang, "home.how5s5t")}</h3><p>{t(lang, "home.how5s5b")}</p></div></div>
      </div>
      <a className="ui-cta" href={DASHBOARD_URL} target="_blank" rel="noreferrer">
        <span className="ui-cta-main"><span className="ui-cta-label">{t(lang, "home.bookNow")}</span></span>
        <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
      </a>
      <h2 className="ui-section-title">{t(lang, "home.payMethods")}</h2>
      <div className="wz-pay-grid">
        <div className="ui-card wz-pay-card"><span className="ui-tile ui-tile--green" aria-hidden="true"><ServiceIcon name="wallet" size={22} /></span><h3>{t(lang, "home.payCash")}</h3><p>{t(lang, "home.payCashBody")}</p></div>
        <div className="ui-card wz-pay-card"><span className="ui-tile ui-tile--sky" aria-hidden="true"><ServiceIcon name="scan" size={22} /></span><h3>QRIS</h3><p>{t(lang, "home.payQrisBody")}</p></div>
        <div className="ui-card wz-pay-card"><span className="ui-tile ui-tile--blue" aria-hidden="true"><ServiceIcon name="bolt" size={22} /></span><h3>Saldo Bakulanku</h3><p>{t(lang, "home.payBalanceBody")}</p></div>
      </div>
    </div>
  );
}
