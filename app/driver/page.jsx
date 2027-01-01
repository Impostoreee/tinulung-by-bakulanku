import Link from "next/link";
import Image from "next/image";
import { getServerLang } from "../lib/i18n/server";
import { driverDict } from "../lib/i18n/driver";

// Judul tab halaman awal driver (inspeksi 12 Des 2026) — pola
// generateMetadata server seperti app/kebijakan-privasi/page.jsx.
export async function generateMetadata() {
  const lang = await getServerLang();
  const d = driverDict[lang] || driverDict.id;
  return { title: d["drv.landing.title"] };
}

// Layar sambutan portal driver — gaya GoPartner, identitas Tinulung.
// (Andrea, 11 Des 2026): background PUTIH, logo di pojok kiri atas,
// versi "v1.0" di pojok kanan atas, kartu ilustrasi driver, sapaan
// rata kiri, tombol Masuk (biru, pill) + Daftar (outline biru),
// catatan status, dan footer © Tinulung di bawah. HANYA pola layout
// GoPartner yang dipakai — bukan warna hijau, logo, teks, atau
// aset Gojek. Ilustrasi driver dibuat sendiri (biru Tinulung).
// Daftar DIWAJIBKAN dulu: dashboard tidak ditautkan di sini,
// dan halaman dashboard/dokumen memang terkunci sesi.
// Server Component: bahasa dibaca dari cookie lewat getServerLang().
// (Chip bahasa dihapus dari portal driver, 11 Des 2026.)
export default async function DriverLanding() {
  const lang = await getServerLang();
  const d = driverDict[lang] || driverDict.id;
  // Tahun footer berjalan (Asia/Jakarta), bukan hardcode.
  const year = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jakarta", year: "numeric" }).format(new Date());
  return (
    <div
      className="drv-landing drv2-page"
      style={{
        minHeight: "100dvh",
        background: "#fff",
        color: "#10233f",
        padding: "1.25rem 1.25rem 1.5rem",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ width: "100%", maxWidth: 560, margin: "0 auto", display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          {/* next/image + width/height asli aset (inspeksi desktop
              12 Des 2026: logo/hero kosong). Asetnya ada & valid di
              public/, tapi <img> polos tanpa dimensi membuat area
              hero runtuh 0px sampai gambar selesai dimuat, dan logo
              PNG 2434×791 (±614 KB) untuk slot setinggi 40px lambat
              tampil. next/image menyajikan varian seukuran slot dan
              memesan kotak aspek sejak render pertama. */}
          {/* width/height = ukuran TAMPIL (123x40, aspek aset sama):
              dengan dimensi asli 2434px, next/image mem-preload
              varian w=3840 (±185 KB) untuk slot 40px; kini varian
              ±256px (±6 KB) untuk layar retina (performa 12 Des). */}
          <Image src="/t-driver-logo-hd.png" alt="T Driver by Bakulanku" width={123} height={40} sizes="123px" priority style={{ height: 40, width: "auto" }} />
          <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "#5b6b80" }}>v1.0</span>
        </div>

        <div style={{ marginTop: "1.25rem", borderRadius: 24, overflow: "hidden", aspectRatio: "960 / 640", background: "#e8f3fe" }}>
          <Image src="/driver-welcome-illustration.webp" alt="Mitra driver Tinulung" width={960} height={640} sizes="(max-width: 600px) calc(100vw - 40px), 560px" priority style={{ display: "block", width: "100%", height: "auto" }} />
        </div>

        <h1 style={{ fontSize: "1.5rem", lineHeight: 1.3, fontWeight: 800, color: "#10233f", margin: "1.5rem 0 0" }}>
          {d["drv.landing.welcome.title"]}
        </h1>
        <p style={{ color: "#5b6b80", fontWeight: 600, lineHeight: 1.55, margin: "0.5rem 0 0" }}>{d["drv.landing.welcome.text"]}</p>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginTop: "1.5rem" }}>
          <Link href="/masuk" className="btn" style={{ borderRadius: 999, padding: "0.9rem 1rem", background: "linear-gradient(120deg,#274ba7,#1b9bff)", fontWeight: 800 }}>
            {d["drv.landing.cta.login"]}
          </Link>
          <Link
            href="/daftar"
            className="btn"
            style={{ borderRadius: 999, padding: "0.9rem 1rem", background: "#fff", color: "#274ba7", border: "2px solid #e2eaf2", fontWeight: 800, boxShadow: "none" }}
          >
            {d["drv.landing.cta.register"]}
          </Link>
        </div>

        <p style={{ fontSize: "0.85rem", fontWeight: 600, color: "#5b6b80", textAlign: "center", margin: "1rem 0 0" }}>
          {d["drv.landing.welcome.registerNote"]}
        </p>
        <p style={{ fontSize: "0.8rem", fontWeight: 600, color: "#5b6b80", textAlign: "center", margin: "auto 0 0", paddingTop: "1.5rem" }}>
          {d["drv.landing.welcome.rights"].replace("{year}", year)}
        </p>
      </div>
    </div>
  );
}
