import BerandaHome from "../components/BerandaHome";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";

export const metadata = { title: "Beranda | Tinulung" };

// Beranda gaya Figma (penyelarasan 11 Des 2026, Kelompok A + D —
// persetujuan Andrea 17:37 WIB): yang ditiru hanya KOMPOSISI/GAYA
// desainnya, identitas gradasi biru Tinulung tetap. Bagian
// interaktif (header gradasi, kartu saldo, grid layanan pastel,
// banner promo voucher asli, Jelajahi T-Food) hidup di BerandaHome
// (client component); halaman ini tetap server component
// (metadata) dan me-render bagian statis di bawahnya (cara pesan,
// band statistik, keunggulan).
// Bagian statis lama "Promo buatmu" DIHAPUS (11 Des 2026,
// Kelompok D): banner promo + ubin Promo di BerandaHome sudah
// menampilkan voucher asli yang sama dan menaut ke
// /dashboard/promo, jadi kartu statis di bawahnya menduplikasi
// promo. Kedua voucher tetap tampil penuh di /dashboard/promo.
// Hero SVG lama (HeroScene) TIDAK dipakai lagi di Beranda; file-nya
// dibiarkan (tidak dipakai tempat lain per 10 Des 2026, tapi tidak
// dihapus). Kartu lama "Pesan lewat dashboard pelanggan Tinulung"
// DIHAPUS (10 Des 2026): menduplikasi tema kartu Saldo/dashboard
// baru di atas. Ubin layanan lama 6 kartu diganti grid pastel
// 4×2 di BerandaHome.
export default async function Beranda() {
  const lang = await getServerLang();
  // Langkah cara pesan — 4 langkah, sesuai alur wizard /pesan-cepat.
  const STEPS = [
    t(lang, "home.step1"),
    t(lang, "home.step2"),
    t(lang, "home.step3"),
    t(lang, "home.step4"),
  ];
  return (
    <>
      <BerandaHome />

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
