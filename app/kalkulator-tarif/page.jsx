import Calculator from "../components/Calculator";
import { SERVICES, totalFare, rupiah, APP_FEE } from "../lib/fares";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";
export const metadata = { title: "Kalkulator Tarif — Tinulung" };
export default async function KalkulatorTarif() {
  const lang = await getServerLang();
  return (
    <>
      <h1>{t(lang, "home.calcTitle")}</h1>
      <p className="lead">{t(lang, "home.calcLead")}</p>
      <Calculator />
      <h2>{t(lang, "home.fareTableTitle")}</h2>
      <div className="card fare-table-wrap" style={{ overflowX: "auto" }}>
        <table className="table">
          <thead><tr><th>{t(lang, "home.fareColService")}</th><th>{t(lang, "home.fareColStatus")}</th><th>5 km</th><th>10 km</th></tr></thead>
          <tbody>
            {SERVICES.map((s) => (
              <tr key={s.id}><td><strong>{s.name}</strong><br /><span style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{t(lang, `home.variant.${s.id}`)}</span></td><td><span className="badge"><span className="dot" /> {s.comingSoon ? t(lang, "home.soon") : t(lang, "home.calcAvailable")}</span></td><td><strong>{s.comingSoon ? <span style={{ color: "#5b6b8c", fontWeight: 500 }}>{t(lang, "home.farePending")}</span> : rupiah(totalFare(s, 5) + APP_FEE)}</strong></td><td><strong>{s.comingSoon ? <span style={{ color: "#5b6b8c", fontWeight: 500 }}>{t(lang, "home.farePending")}</span> : rupiah(totalFare(s, 10) + APP_FEE)}</strong></td></tr>
            ))}
          </tbody>
        </table>
        <p>{t(lang, "home.fareNote")}</p>
      </div>
      {/* Kartu per layanan untuk HP: tabel di atas disembunyikan di layar
          kecil supaya tidak ada kolom yang terpotong di tepi layar. */}
      <div className="fare-cards">
        {SERVICES.map((s) => (
          <div className="card fare-card" key={s.id}>
            <div className="fare-card-head">
              <div><strong>{s.name}</strong><br /><span style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{t(lang, `home.variant.${s.id}`)}</span></div>
              <span className="badge"><span className="dot" /> {s.comingSoon ? t(lang, "home.soon") : t(lang, "home.calcAvailable")}</span>
            </div>
            <div className="fare-card-prices">
              <div><span>{t(lang, "home.fareExample5")}</span><strong>{s.comingSoon ? t(lang, "home.farePending") : rupiah(totalFare(s, 5) + APP_FEE)}</strong></div>
              <div><span>{t(lang, "home.fareExample10")}</span><strong>{s.comingSoon ? t(lang, "home.farePending") : rupiah(totalFare(s, 10) + APP_FEE)}</strong></div>
            </div>
          </div>
        ))}
        <p>{t(lang, "home.fareNoteCards")}</p>
      </div>
    </>
  );
}
