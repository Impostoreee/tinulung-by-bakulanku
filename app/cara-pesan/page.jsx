import { DASHBOARD_URL } from "../lib/fares";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";
export const metadata = { title: "Cara Pesan | Tinulung" };
export default async function CaraPesan() {
  const lang = await getServerLang();
  return (
    <>
      <h1>{t(lang, "home.how5Title")}</h1>
      <p className="lead">{t(lang, "home.how5Lead")}</p>
      {/* Daftar 5 langkah ala Gojek: buka aplikasi, ketik tujuan,
          konfirmasi jemput, pilih bayar, driver datang. Wording sama
          dengan pratinjau gaya Gojek; daftar bernomor dengan garis
          putus-putus antar langkah. */}
      <div className="steps steps-five steps-numbered">
        <div className="step"><div><h3 style={{ margin: 0 }}>{t(lang, "home.how5s1t")}</h3><p>{t(lang, "home.how5s1b")}</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>{t(lang, "home.how5s2t")}</h3><p>{t(lang, "home.how5s2b")}</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>{t(lang, "home.how5s3t")}</h3><p>{t(lang, "home.how5s3b")}</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>{t(lang, "home.how5s4t")}</h3><p>{t(lang, "home.how5s4b")}</p></div></div>
        <div className="step"><div><h3 style={{ margin: 0 }}>{t(lang, "home.how5s5t")}</h3><p>{t(lang, "home.how5s5b")}</p></div></div>
      </div>
      <div style={{ marginTop: "1.5rem" }}><a className="btn" href={DASHBOARD_URL} target="_blank" rel="noreferrer">{t(lang, "home.bookNow")}</a></div>
      <h2>{t(lang, "home.payMethods")}</h2>
      <div className="grid grid-3">
        <div className="card"><h3>{t(lang, "home.payCash")}</h3><p>{t(lang, "home.payCashBody")}</p></div>
        <div className="card"><h3>QRIS</h3><p>{t(lang, "home.payQrisBody")}</p></div>
        <div className="card"><h3>Saldo Bakulanku</h3><p>{t(lang, "home.payBalanceBody")}</p></div>
      </div>
    </>
  );
}
