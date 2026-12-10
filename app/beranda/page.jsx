import Link from "next/link";
import BerandaHome from "../components/BerandaHome";
import { PROMOS } from "../lib/promos";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";

export const metadata = { title: "Beranda | Tinulung" };

// Beranda gaya screenshot Andrea (10 Des 2026 17:34 WIB) — yang
// ditiru hanya TATA LETAK & ALURNYA, warna tetap biru Bakulanku.
// Bagian interaktif (kolom pencarian, sheet "Lainnya", kartu Saldo)
// hidup di BerandaHome (client component); halaman ini tetap server
// component (metadata) dan me-render bagian statis di bawahnya.
// Hero SVG lama (HeroScene) TIDAK dipakai lagi di Beranda; file-nya
// dibiarkan (tidak dipakai tempat lain per 10 Des 2026, tapi tidak
// dihapus). Kartu lama "Pesan lewat dashboard pelanggan Tinulung"
// DIHAPUS (10 Des 2026): menduplikasi tema kartu Saldo/dashboard
// baru di atas. Ubin layanan lama 6 kartu diganti baris 3 ubin +
// kartu baris kedua 5 ikon di BerandaHome.
export default async function Beranda() {
  const lang = await getServerLang();
  // Langkah cara pesan — 4 langkah, sesuai alur wizard /pesan-cepat.
  const STEPS = [
    t(lang, "home.step1"),
    t(lang, "home.step2"),
    t(lang, "home.step3"),
    t(lang, "home.step4"),
  ];
  // Teks voucher dibaca dari app/lib/promos.js — field *_en dipakai
  // bila ada (agen dashboard), fallback ke teks Indonesia. Fallback
  // kamus hanya dipakai bila nilai Indonesianya sama dengan yang
  // dikenal (mis. badge "Pengguna baru"); nilai lain tampil apa adanya.
  const promoText = (p, field, fallbackKey, idValue) => {
    if (lang === "en" && p[`${field}_en`]) return p[`${field}_en`];
    if (fallbackKey && idValue && p[field] === idValue) return t(lang, fallbackKey);
    return p[field];
  };
  return (
    <>
      <BerandaHome />

      {/* Promo buatmu — urutan Beranda ala video referensi Gojek
          (10 Des 2026): pencarian -> layanan -> saldo -> promo /
          rekomendasi. Hanya 2 voucher ASLI Tinulung (PROMOS);
          tanpa promo karangan. Angka "maks Rp7.000" tidak tampil
          di kartu (hanya ada di S&K voucher 2 di /dashboard/promo). */}
      <div className="hm-promo-head">
        <h2>{t(lang, "home.promoTitle")}</h2>
        <Link href="/dashboard/promo">{t(lang, "home.promoSeeAll")}</Link>
      </div>
      <div className="hm-promo-grid">
        {PROMOS.map((p) => (
          <Link key={p.id} href="/dashboard/promo" className="hm-promo-card">
            <div className="hm-promo-banner">
              {promoText(p, "bannerTitle")}
              {p.badge ? <small>{promoText(p, "badge", "home.promoBadgeNew", "Pengguna baru")}</small> : null}
            </div>
            <div className="hm-promo-body">
              <strong>{promoText(p, "serviceLabel")}</strong> · {promoText(p, "validity", "home.promoValidity", "Berlaku selama promo berjalan")}
            </div>
          </Link>
        ))}
      </div>

      {/* Cara Pesan ala Gojek: daftar 4 langkah bernomor dengan garis
          putus-putus antar langkah — sesuai alur wizard 4 langkah. */}
      <h2>{t(lang, "home.howTitle")}</h2>
      <div className="steps steps-four steps-numbered">
        {STEPS.map((s) => (
          <div className="step" key={s}><div><h3>{s}</h3></div></div>
        ))}
      </div>

      {/* Band statistik: hanya angka nyata, tidak ada yang dikarang. */}
      <div className="stat-band">
        <div><strong>6</strong><span>{t(lang, "home.statRegions")}</span></div>
        <div><strong>6</strong><span>{t(lang, "home.statServices")}</span></div>
        <div><strong>3</strong><span>{t(lang, "home.statPayments")}</span></div>
      </div>

      <h2>{t(lang, "home.whyTitle")}</h2>
      <p className="lead">{t(lang, "home.whyLead")}</p>
      <div className="grid grid-3">
        <div className="card"><h3>{t(lang, "home.why1Title")}</h3><p>{t(lang, "home.why1Body")}</p></div>
        <div className="card"><h3>{t(lang, "home.why2Title")}</h3><p>{t(lang, "home.why2Body")}</p></div>
        <div className="card"><h3>{t(lang, "home.why3Title")}</h3><p>{t(lang, "home.why3Body")}</p></div>
      </div>
    </>
  );
}
