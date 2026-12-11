import Link from "next/link";
import ServiceIcon from "../components/ServiceIcon";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";

export async function generateMetadata() {
  const lang = await getServerLang();
  return { title: t(lang, "help.meta.privacy") };
}

// Halaman "Kebijakan Privasi" Tinulung (11 Des 2026). Ditulis dari
// praktik nyata Tinulung saja (lihat kunci help.privacy.* di
// app/lib/i18n/help.js) — bukan salinan teks hukum referensi dan tanpa
// klaim praktik yang belum ada. Struktur mengikuti halaman Ketentuan
// Layanan (kelas .kl-* dipakai ulang) supaya tampil konsisten.
// DUA BAHASA (i18n): seluruh teks lewat t(lang, "help.privacy.…").
export default async function PrivacyPage() {
  const lang = await getServerLang();
  return (
    <div className="kl-page">
      <div className="kl-head">
        <Link href="/tanya-jawab" className="kl-back" aria-label={t(lang, "help.privacy.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="kl-title ui-screen-title">{t(lang, "help.privacy.title")}</h1>
      </div>

      <p className="kl-date">{t(lang, "help.privacy.effective")}</p>
      <p className="kl-intro">{t(lang, "help.privacy.intro")}</p>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.privacy.s1.title")}</h2>
        <p>{t(lang, "help.privacy.s1.p1")}</p>
        <p>{t(lang, "help.privacy.s1.p2")}</p>
        <p>{t(lang, "help.privacy.s1.p3")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.privacy.s2.title")}</h2>
        <p>{t(lang, "help.privacy.s2.p1")}</p>
        <p>{t(lang, "help.privacy.s2.p2")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.privacy.s3.title")}</h2>
        <p>{t(lang, "help.privacy.s3.p1")}</p>
        <p>{t(lang, "help.privacy.s3.p2")}</p>
        <p>{t(lang, "help.privacy.s3.p3")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.privacy.s4.title")}</h2>
        <p>{t(lang, "help.privacy.s4.p1")}</p>
        <p>{t(lang, "help.privacy.s4.p2")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.privacy.s5.title")}</h2>
        <p>{t(lang, "help.privacy.s5.p1")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.privacy.s6.title")}</h2>
        <p>{t(lang, "help.privacy.s6.p1")}</p>
        <p>{t(lang, "help.privacy.s6.p2")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.privacy.s7.title")}</h2>
        <p>{t(lang, "help.privacy.s7.p1")}</p>
        <p>
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>
        </p>
      </section>
    </div>
  );
}
