import Link from "next/link";
import { getServerLang } from "../lib/i18n/server";
import { driverDict } from "../lib/i18n/driver";

// Layar sambutan portal driver — SATU-SATUNYA isi beranda
// subdomain driver.tinulung.web.id (Andrea, 11 Des 2026):
// kartu sambutan ala GoPartner, tampil layar penuh (100dvh,
// tanpa sudut membulat), HANYA logo + sapaan + tombol Login /
// Daftar + catatan status + © 2026 Tinulung. Semua seksi teks
// di bawahnya (keuntungan, syarat dokumen, cara gabung, kartu
// "Yang perlu diketahui") DIHAPUS atas perintah Andrea —
// info syarat dokumen tetap ada di halaman /daftar dan /dokumen.
// Daftar DIWAJIBKAN dulu: dashboard tidak ditautkan di sini,
// dan halaman dashboard/dokumen memang terkunci sesi.
// Identitas tetap biru Tinulung — bukan hijau/logo/ilustrasi Gojek.
// Server Component: bahasa dibaca dari cookie lewat getServerLang().
// (Chip bahasa dihapus dari portal driver, 11 Des 2026.)
export default async function DriverLanding() {
  const lang = await getServerLang();
  const d = driverDict[lang] || driverDict.id;
  return (
    <div
      className="hero"
      style={{
        minHeight: "100dvh",
        borderRadius: 0,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        textAlign: "center",
      }}
    >
      <div style={{ width: "100%", maxWidth: 560 }}>
        <img src="/tinulung-logo-lockup-white.png" alt="Tinulung by Bakulanku" className="ao-lockup" style={{ width: 110, margin: "0 auto 1rem" }} />
        <h1>{d["drv.landing.welcome.title"]}</h1>
        <p>{d["drv.landing.welcome.text"]}</p>
        <div className="hero-ctas" style={{ flexDirection: "column", alignItems: "stretch" }}>
          <Link href="/masuk" className="btn">{d["drv.landing.cta.login"]}</Link>
          <Link href="/daftar" className="btn btn-ghost" style={{ background: "transparent", color: "#fff", borderColor: "#fff" }}>{d["drv.landing.cta.register"]}</Link>
        </div>
        <p style={{ fontSize: "0.85rem", marginTop: "1rem" }}>{d["drv.landing.welcome.registerNote"]}</p>
        <p style={{ fontSize: "0.8rem", marginTop: "0.5rem", color: "rgba(255,255,255,0.7)" }}>{d["drv.landing.welcome.rights"]}</p>
      </div>
    </div>
  );
}
