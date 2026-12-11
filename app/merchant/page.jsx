import Link from "next/link";
import { getServerLang } from "../lib/i18n/server";
import { merchantDict } from "../lib/i18n/merchant";

// Layar sambutan portal merchant — pola sambutan driver
// (app/driver/page.jsx): background PUTIH, logo di pojok kiri atas,
// versi "v1.0" di pojok kanan atas, kartu gambar, sapaan rata kiri,
// tombol Masuk (biru, pill) + Daftar (outline biru), catatan status,
// ketentuan kemitraan + syarat pendaftaran, dan © 2026 Tinulung di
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
  const terms = [
    ["mrc.landing.terms.commissionTitle", "mrc.landing.terms.commissionText"],
    ["mrc.landing.terms.payoutTitle", "mrc.landing.terms.payoutText"],
    ["mrc.landing.terms.freeTitle", "mrc.landing.terms.freeText"],
  ];
  const requirements = [
    "mrc.landing.requirements.owner",
    "mrc.landing.requirements.shop",
    "mrc.landing.requirements.bank",
  ];
  return (
    <div
      className="mrc-landing"
      style={{
        minHeight: "100dvh",
        background: "#fff",
        color: "#111827",
        padding: "1.25rem 1.25rem 1.5rem",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ width: "100%", maxWidth: 560, margin: "0 auto", display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <img src="/tinulung-wordmark.png" alt="Tinulung by Bakulanku" style={{ height: 36, width: "auto" }} />
          <span style={{ fontSize: "0.85rem", color: "#6b7280" }}>v1.0</span>
        </div>

        <div style={{ marginTop: "1.25rem", borderRadius: 24, overflow: "hidden" }}>
          <img src="/hero-makanan.jpg" alt="T-Food Tinulung" style={{ display: "block", width: "100%" }} />
        </div>

        <h1 style={{ fontSize: "1.5rem", lineHeight: 1.3, fontWeight: 800, color: "#111827", margin: "1.5rem 0 0" }}>
          {d["mrc.landing.welcome.title"]}
        </h1>
        <p style={{ color: "#4b5563", margin: "0.5rem 0 0" }}>{d["mrc.landing.welcome.text"]}</p>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginTop: "1.5rem" }}>
          <Link href="/merchant/masuk" className="btn" style={{ borderRadius: 999, padding: "0.9rem 1rem" }}>
            {d["mrc.landing.cta.login"]}
          </Link>
          <Link
            href="/merchant/daftar"
            className="btn"
            style={{ borderRadius: 999, padding: "0.9rem 1rem", background: "#fff", color: "#274BA7", border: "1.5px solid #274BA7", boxShadow: "none" }}
          >
            {d["mrc.landing.cta.register"]}
          </Link>
        </div>

        <p style={{ fontSize: "0.85rem", color: "#6b7280", textAlign: "center", margin: "1rem 0 0" }}>
          {d["mrc.landing.registerNote"]}
        </p>

        <h2 style={{ fontSize: "1.1rem", fontWeight: 800, color: "#111827", margin: "2rem 0 0" }}>
          {d["mrc.landing.terms.title"]}
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginTop: "0.75rem" }}>
          {terms.map(([titleKey, textKey]) => (
            <div
              key={titleKey}
              style={{ background: "#f2f6fd", border: "1px solid #dbe6f7", borderRadius: 16, padding: "0.9rem 1rem" }}
            >
              <p style={{ margin: 0, fontWeight: 800, color: "#274BA7" }}>{d[titleKey]}</p>
              <p style={{ margin: "0.25rem 0 0", color: "#4b5563", fontSize: "0.92rem" }}>{d[textKey]}</p>
            </div>
          ))}
        </div>

        <h2 style={{ fontSize: "1.1rem", fontWeight: 800, color: "#111827", margin: "2rem 0 0" }}>
          {d["mrc.landing.requirements.title"]}
        </h2>
        <ul style={{ margin: "0.75rem 0 0", paddingLeft: "1.2rem", color: "#4b5563", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {requirements.map((key) => (
            <li key={key}>{d[key]}</li>
          ))}
        </ul>

        <p style={{ fontSize: "0.8rem", color: "#9ca3af", textAlign: "center", margin: "auto 0 0", paddingTop: "1.5rem" }}>
          {d["mrc.landing.rights"]}
        </p>
      </div>
    </div>
  );
}
