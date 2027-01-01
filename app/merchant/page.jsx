import Link from "next/link";
import Image from "next/image";
import { getServerLang } from "../lib/i18n/server";
import { merchantDict } from "../lib/i18n/merchant";
import { MrcIcon } from "./icons";

// Layar sambutan portal merchant — pola sambutan driver
// (app/driver/page.jsx): background PUTIH, logo di pojok kiri atas,
// versi "v1.0" di pojok kanan atas, kartu gambar, sapaan rata kiri,
// tombol Masuk (biru, pill) + Daftar (outline biru), catatan status,
// ketentuan kemitraan + syarat pendaftaran, dan footer © Tinulung di
// bawah. Identitas biru Tinulung (#274BA7 → #1B9BFF); logo wordmark
// dan foto makanan memakai aset yang sudah ada di public/.
// Ketentuan yang ditampilkan adalah keputusan Andrea (11 Des 2026):
// komisi merchant 10%, pencairan H+1, daftar gratis + verifikasi
// manual admin. TIDAK ada angka jumlah merchant/pelanggan/kota dan
// tidak ada fitur saldo/menu/order di sini (menyusul batch berikut).
// Tautan memakai bentuk /merchant/* supaya jalan di subdomain
// merchant.tinulung.web.id (redirect middleware), domain utama, dan
// preview. Server Component: bahasa dari cookie lewat getServerLang().
export default async function MerchantLanding() {
  const lang = await getServerLang();
  const d = merchantDict[lang] || merchantDict.id;
  // Tahun footer berjalan (Asia/Jakarta), bukan hardcode.
  const year = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jakarta", year: "numeric" }).format(new Date());
  const terms = [
    ["percent", "mrc.landing.terms.commissionTitle", "mrc.landing.terms.commissionText"],
    ["bank", "mrc.landing.terms.payoutTitle", "mrc.landing.terms.payoutText"],
    ["idcard", "mrc.landing.terms.ktpTitle", "mrc.landing.terms.ktpText"],
    ["shield", "mrc.landing.terms.freeTitle", "mrc.landing.terms.freeText"],
  ];
  const requirements = [
    "mrc.landing.requirements.owner",
    "mrc.landing.requirements.shop",
    "mrc.landing.requirements.bank",
  ];
  return (
    <div className="mrc-landing">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <Image src="/tinulung-wordmark.png" alt="Tinulung by Bakulanku" width={420} height={158} sizes="96px" priority style={{ height: 34, width: "auto" }} />
        <span style={{ fontSize: 13, color: "#98A2B3", fontWeight: 600 }}>v1.0</span>
      </div>

      <div className="mrc-hero">
        <span className="mrc-plate" style={{ width: 120, height: 120, right: -34, top: -34 }} />
        <span className="mrc-plate" style={{ width: 72, height: 72, right: 34, bottom: -30 }} />
        <h1>{d["mrc.landing.welcome.title"]}</h1>
        <p>{d["mrc.landing.welcome.text"]}</p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}>
        <Link href="/merchant/daftar" className="btn">
          {d["mrc.landing.cta.register"]}
        </Link>
        <Link href="/merchant/masuk" className="btn btn-ghost">
          {d["mrc.landing.cta.login"]}
        </Link>
      </div>

      {terms.map(([icon, titleKey, textKey]) => (
        <div key={titleKey} className="mrc-benefit">
          <span className="mrc-ic"><MrcIcon name={icon} size={22} /></span>
          <div>
            <b>{d[titleKey]}</b>
            <p>{d[textKey]}</p>
          </div>
        </div>
      ))}

      <h2 className="mrc-sec">{d["mrc.landing.requirements.title"]}</h2>
      <div className="card">
        {requirements.map((key) => (
          <div key={key} className="mrc-check">
            <span className="mrc-tick"><MrcIcon name="check" size={13} /></span>
            <span>{d[key]}</span>
          </div>
        ))}
      </div>

      <p style={{ fontSize: 13.5, color: "#667085", textAlign: "center", margin: "14px 0 0", lineHeight: 1.55 }}>
        {d["mrc.landing.registerNote"]}
      </p>
      <p style={{ fontSize: 12.5, color: "#98A2B3", textAlign: "center", margin: "22px 0 0" }}>
        {d["mrc.landing.rights"].replace("{year}", year)}
      </p>
    </div>
  );
}
