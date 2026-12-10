import Link from "next/link";
import { getServerLang } from "../lib/i18n/server";
import { driverDict } from "../lib/i18n/driver";

// Layar sambutan portal driver — gaya GoPartner, identitas Tinulung.
// (Andrea, 11 Des 2026): background PUTIH, logo di pojok kiri atas,
// versi "v1.0" di pojok kanan atas, kartu ilustrasi driver, sapaan
// rata kiri, tombol Masuk (biru, pill) + Daftar (outline biru),
// catatan status, dan © 2026 Tinulung di bawah. HANYA pola layout
// GoPartner yang dipakai — bukan warna hijau, logo, teks, atau
// aset Gojek. Ilustrasi driver dibuat sendiri (biru Tinulung).
// Daftar DIWAJIBKAN dulu: dashboard tidak ditautkan di sini,
// dan halaman dashboard/dokumen memang terkunci sesi.
// Server Component: bahasa dibaca dari cookie lewat getServerLang().
// (Chip bahasa dihapus dari portal driver, 11 Des 2026.)
export default async function DriverLanding() {
  const lang = await getServerLang();
  const d = driverDict[lang] || driverDict.id;
  return (
    <div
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
          <span style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <img src="/tinulung-logo-hd.png" alt="Tinulung" style={{ width: 34, height: 34 }} />
            <span style={{ fontWeight: 800, fontSize: "1.15rem", color: "#111827" }}>Tinulung</span>
          </span>
          <span style={{ fontSize: "0.85rem", color: "#6b7280" }}>v1.0</span>
        </div>

        <div style={{ marginTop: "1.25rem", borderRadius: 24, overflow: "hidden" }}>
          <img src="/driver-welcome-illustration.webp" alt="Mitra driver Tinulung" style={{ display: "block", width: "100%" }} />
        </div>

        <h1 style={{ fontSize: "1.5rem", lineHeight: 1.3, fontWeight: 800, color: "#111827", margin: "1.5rem 0 0" }}>
          {d["drv.landing.welcome.title"]}
        </h1>
        <p style={{ color: "#4b5563", margin: "0.5rem 0 0" }}>{d["drv.landing.welcome.text"]}</p>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginTop: "1.5rem" }}>
          <Link href="/masuk" className="btn" style={{ borderRadius: 999, padding: "0.9rem 1rem" }}>
            {d["drv.landing.cta.login"]}
          </Link>
          <Link
            href="/daftar"
            className="btn"
            style={{ borderRadius: 999, padding: "0.9rem 1rem", background: "#fff", color: "#274BA7", border: "1.5px solid #274BA7", boxShadow: "none" }}
          >
            {d["drv.landing.cta.register"]}
          </Link>
        </div>

        <p style={{ fontSize: "0.85rem", color: "#6b7280", textAlign: "center", margin: "1rem 0 0" }}>
          {d["drv.landing.welcome.registerNote"]}
        </p>
        <p style={{ fontSize: "0.8rem", color: "#9ca3af", textAlign: "center", margin: "auto 0 0", paddingTop: "1.5rem" }}>
          {d["drv.landing.welcome.rights"]}
        </p>
      </div>
    </div>
  );
}
