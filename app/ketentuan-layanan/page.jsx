import Link from "next/link";
import ServiceIcon from "../components/ServiceIcon";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";

export async function generateMetadata() {
  const lang = await getServerLang();
  return { title: t(lang, "help.meta.terms") };
}

// Halaman "Ketentuan Layanan" Tinulung (10 Des 2026). STRUKTUR
// (urutan 20 bagian + ringkasan "poin-poin penting" di awal)
// mengikuti halaman Syarat dan Ketentuan aplikasi ojek referensi
// (gojek.com/id-id/terms-and-condition/gojek) atas permintaan
// Andrea — teksnya ditulis BARU untuk Tinulung dengan fakta asli
// (layanan, wilayah, tarif, pembayaran, voucher, poin, kontak),
// BUKAN salinan kata per kata teks hukum referensi. Yang sengaja
// TIDAK ditulis: nama PT/CV, alamat usaha, nomor registrasi
// (tidak ada PT); batas usia (belum diputuskan); biaya layanan
// tambahan dan biaya pembatalan (belum diputuskan); klaim asuransi
// kecelakaan (Tinulung tidak punya); sub-bagian otentikasi
// perangkat sidik jari/wajah dan akun dorman/pentautan akun
// (fitur/kebijakan itu belum ada di Tinulung). Kebijakan Privasi
// rinci adalah halaman terpisah (langkah lanjutan).
//
// DUA BAHASA (i18n, 10 Des 2026): seluruh teks lewat
// t(lang, "help.terms.…") dari app/lib/i18n/help.js — 20 bagian
// + ringkasan diterjemahkan penuh ke English; angka, nama layanan,
// dan email cs@bakulanku.web.id sama di kedua bahasa.
export default async function TermsPage() {
  const lang = await getServerLang();
  return (
    <div className="kl-page">
      <div className="kl-head">
        <Link href="/tanya-jawab" className="kl-back" aria-label={t(lang, "help.terms.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="kl-title ui-screen-title">{t(lang, "help.terms.title")}</h1>
      </div>

      <p className="kl-date">{t(lang, "help.terms.effective")}</p>
      <p className="kl-intro">{t(lang, "help.terms.greeting")}</p>
      <p className="kl-intro">{t(lang, "help.terms.intro")}</p>
      <ul className="kl-summary ui-card">
        <li>{t(lang, "help.terms.sum1")}</li>
        <li>{t(lang, "help.terms.sum2")}</li>
        <li>{t(lang, "help.terms.sum3")}</li>
        <li>{t(lang, "help.terms.sum4")}</li>
        <li>{t(lang, "help.terms.sum5")}</li>
        <li>{t(lang, "help.terms.sum6")}</li>
        <li>{t(lang, "help.terms.sum7")}</li>
      </ul>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s1.title")}</h2>
        <p>{t(lang, "help.terms.s1.p1")}</p>
        <p>{t(lang, "help.terms.s1.p2")}</p>
        <p>{t(lang, "help.terms.s1.p3")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s2.title")}</h2>
        <p>{t(lang, "help.terms.s2.p1")}</p>
        <p>{t(lang, "help.terms.s2.p2")}</p>
        <p>{t(lang, "help.terms.s2.p3")}</p>
        <p>{t(lang, "help.terms.s2.p4")}</p>
        <p>{t(lang, "help.terms.s2.p5")}</p>
        <p>{t(lang, "help.terms.s2.p6")}</p>
        <p>{t(lang, "help.terms.s2.p7")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s3.title")}</h2>
        <p>{t(lang, "help.terms.s3.p1")}</p>
        <p>{t(lang, "help.terms.s3.p2")}</p>
        <p>{t(lang, "help.terms.s3.p3")}</p>
        <p>{t(lang, "help.terms.s3.p4")}</p>
        <p>{t(lang, "help.terms.s3.p5")}</p>
        <p>{t(lang, "help.terms.s3.p6")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s4.title")}</h2>
        <p>{t(lang, "help.terms.s4.p1")}</p>
        <ul>
          <li>
            <strong>T-Bike</strong> — {t(lang, "help.terms.s4.li1")}
          </li>
          <li>
            <strong>T-Car</strong> — {t(lang, "help.terms.s4.li2")}
          </li>
          <li>
            <strong>T-Delivere</strong> — {t(lang, "help.terms.s4.li3")}
          </li>
          <li>
            <strong>T-Mart</strong> — {t(lang, "help.terms.s4.li4")}
          </li>
          <li>
            <strong>T-Shop</strong> — {t(lang, "help.terms.s4.li5")}
          </li>
          <li>
            <strong>T-Food</strong> — {t(lang, "help.terms.s4.li6")}
          </li>
        </ul>
        <p>{t(lang, "help.terms.s4.p2")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s5.title")}</h2>
        <p>{t(lang, "help.terms.s5.p1")}</p>
        <p>{t(lang, "help.terms.s5.p2")}</p>
        <p>{t(lang, "help.terms.s5.p3")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s6.title")}</h2>
        <p>{t(lang, "help.terms.s6.p1")}</p>
        <p>{t(lang, "help.terms.s6.p2")}</p>
        <ul>
          <li>
            <strong>{t(lang, "help.terms.s6.li1a")}</strong>{" "}
            {t(lang, "help.terms.s6.li1b")}
          </li>
          <li>
            <strong>{t(lang, "help.terms.s6.li2a")}</strong>
            {t(lang, "help.terms.s6.li2b")}
          </li>
        </ul>
        <p>
          {t(lang, "help.terms.s6.p3a")}{" "}
          <Link href="/dashboard/promo">{t(lang, "help.terms.s6.p3link")}</Link>.
        </p>
        <p>{t(lang, "help.terms.s6.p4")}</p>
        <p>{t(lang, "help.terms.s6.p5")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s7.title")}</h2>
        <p>{t(lang, "help.terms.s7.p1")}</p>
        <p>{t(lang, "help.terms.s7.p2")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s8.title")}</h2>
        <p>{t(lang, "help.terms.s8.p1")}</p>
        <p>{t(lang, "help.terms.s8.p2")}</p>
        <p>
          {t(lang, "help.terms.s8.p3a")}{" "}
          <Link href="/tanya-jawab">{t(lang, "help.terms.s8.p3link")}</Link>{" "}
          {t(lang, "help.terms.s8.p3b")}{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>.
        </p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s9.title")}</h2>
        <p>{t(lang, "help.terms.s9.p1")}</p>
        <p>{t(lang, "help.terms.s9.p2")}</p>
        <p>{t(lang, "help.terms.s9.p3")}</p>
        <p>{t(lang, "help.terms.s9.p4")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s10.title")}</h2>
        <p>{t(lang, "help.terms.s10.p1")}</p>
        <p>{t(lang, "help.terms.s10.p2")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s11.title")}</h2>
        <p>{t(lang, "help.terms.s11.p1")}</p>
        <p>{t(lang, "help.terms.s11.p2")}</p>
        <p>{t(lang, "help.terms.s11.p3")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s12.title")}</h2>
        <p>
          {t(lang, "help.terms.s12.p1a")}{" "}
          <Link href="/tanya-jawab">{t(lang, "help.terms.s12.p1link")}</Link>{" "}
          {t(lang, "help.terms.s12.p1b")}{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>.{" "}
          {t(lang, "help.terms.s12.p1c")}
        </p>
        <p>{t(lang, "help.terms.s12.p2")}</p>
        <p>{t(lang, "help.terms.s12.p3")}</p>
        <p>{t(lang, "help.terms.s12.p4")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s13.title")}</h2>
        <p>{t(lang, "help.terms.s13.p1")}</p>
        <ul>
          <li>{t(lang, "help.terms.s13.li1")}</li>
          <li>{t(lang, "help.terms.s13.li2")}</li>
          <li>{t(lang, "help.terms.s13.li3")}</li>
          <li>{t(lang, "help.terms.s13.li4")}</li>
        </ul>
        <p>
          {t(lang, "help.terms.s13.p2a")}{" "}
          <Link href="/tanya-jawab">{t(lang, "help.terms.s13.p2link")}</Link>{" "}
          {t(lang, "help.terms.s13.p2b")}{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>.{" "}
          {t(lang, "help.terms.s13.p2c")}
        </p>
        <p>{t(lang, "help.terms.s13.p3")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s14.title")}</h2>
        <p>{t(lang, "help.terms.s14.p1")}</p>
        <p>
          {t(lang, "help.terms.s14.p2a")}{" "}
          <Link href="/tanya-jawab">{t(lang, "help.terms.s14.p2link")}</Link>{" "}
          {t(lang, "help.terms.s14.p2b")}{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>.
        </p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s15.title")}</h2>
        <p>{t(lang, "help.terms.s15.p1")}</p>
        <p>{t(lang, "help.terms.s15.p2")}</p>
        <p>{t(lang, "help.terms.s15.p3")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s16.title")}</h2>
        <p>{t(lang, "help.terms.s16.p1")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s17.title")}</h2>
        <p>{t(lang, "help.terms.s17.p1")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s18.title")}</h2>
        <p>{t(lang, "help.terms.s18.p1")}</p>
        <p>{t(lang, "help.terms.s18.p2")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s19.title")}</h2>
        <p>{t(lang, "help.terms.s19.p1")}</p>
        <p>{t(lang, "help.terms.s19.p2")}</p>
        <p>{t(lang, "help.terms.s19.p3")}</p>
        <p>{t(lang, "help.terms.s19.p4")}</p>
        <p>{t(lang, "help.terms.s19.p5")}</p>
        <p>{t(lang, "help.terms.s19.p6")}</p>
      </section>

      <section className="kl-section ui-card">
        <h2>{t(lang, "help.terms.s20.title")}</h2>
        <p>
          {t(lang, "help.terms.s20.p1a")}{" "}
          <Link href="/tanya-jawab">{t(lang, "help.terms.s20.p1link")}</Link>{" "}
          {t(lang, "help.terms.s20.p1b")}{" "}
          <a href="mailto:cs@bakulanku.web.id">cs@bakulanku.web.id</a>.{" "}
          {t(lang, "help.terms.s20.p1c")}
        </p>
      </section>
    </div>
  );
}
