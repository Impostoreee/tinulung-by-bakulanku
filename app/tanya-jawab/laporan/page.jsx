import Link from "next/link";
import ServiceIcon from "../../components/ServiceIcon";
import { CONTACT_EMAIL } from "../../lib/help-topics";
import { getServerLang } from "../../lib/i18n/server";
import { t } from "../../lib/i18n/index";

export async function generateMetadata() {
  const lang = await getServerLang();
  return { title: t(lang, "help.meta.reports") };
}

// Halaman "Laporan saya" — keadaan kosong yang jujur. TIDAK ADA
// form pengiriman laporan dan TIDAK ADA backend laporan (tabel/API):
// sistem laporan sungguhan (form + simpan ke DB + daftar + admin)
// adalah langkah lanjutan bila Andrea memintanya.
export default async function MyReportsPage() {
  const lang = await getServerLang();
  return (
    <div className="hl-page">
      <div className="hl-head">
        <Link href="/tanya-jawab" className="hl-back" aria-label={t(lang, "help.reports.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="hl-title">{t(lang, "help.myReports")}</h1>
      </div>
      <div className="hl-report-empty">
        <p className="hl-empty-title">{t(lang, "help.reports.emptyTitle")}</p>
        <p className="hl-empty-sub">{t(lang, "help.reports.emptySub")}</p>
        <a className="btn" href={`mailto:${CONTACT_EMAIL}`}>
          {t(lang, "help.contactUs")}
        </a>
      </div>
    </div>
  );
}
