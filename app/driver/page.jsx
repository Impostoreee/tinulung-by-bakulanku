import Link from "next/link";
import { getServerLang } from "../lib/i18n/server";
import { driverDict } from "../lib/i18n/driver";
import LanguageChip from "./LanguageChip";

// Landing rekrutmen Mitra Driver Tinulung — Karesidenan Madiun.
// Halaman ini adalah beranda subdomain driver.tinulung.web.id
// (middleware memetakan / di subdomain ke rute ini); di domain
// utama, /driver dialihkan permanen ke subdomain itu.
// Syarat dokumen: KTP + SIM + STNK + foto kendaraan + foto wajah
// (wajib), SKCK OPSIONAL (ditulis jelas opsional).
// Yang ditulis di sini hanya fakta yang sudah ada: bagi hasil
// 95% driver / 5% Tinulung, jam ONLINE diatur sendiri, layanan
// T-Bike/T-Car/T-Delivere/T-Mart/T-Shop (+ T-Food segera).
// JANGAN tulis angka penghasilan, jumlah driver, bonus, atau
// testimoni — tidak ada sumbernya di sistem.
// Server Component: bahasa dibaca dari cookie lewat getServerLang()
// (10 Des 2026, i18n batch kedua); chip bahasa di atas adalah
// client component (LanguageChip) yang di-render dari sini.
export default async function DriverLanding() {
  const lang = await getServerLang();
  const d = driverDict[lang] || driverDict.id;
  const syarat = [
    { doc: "KTP", note: d["drv.landing.docs.ktp"] },
    { doc: "SIM", note: d["drv.landing.docs.sim"] },
    { doc: "STNK", note: d["drv.landing.docs.stnk"] },
    { doc: d["drv.landing.docs.vehiclePhotoName"], note: d["drv.landing.docs.vehiclePhoto"] },
    { doc: d["drv.landing.docs.facePhotoName"], note: d["drv.landing.docs.facePhoto"] },
    { doc: "SKCK", note: d["drv.landing.docs.skck"], optional: true },
  ];
  const benefits = [
    { title: d["drv.landing.benefits.splitTitle"], text: d["drv.landing.benefits.splitText"] },
    { title: d["drv.landing.benefits.flexTitle"], text: d["drv.landing.benefits.flexText"] },
    { title: d["drv.landing.benefits.servicesTitle"], text: d["drv.landing.benefits.servicesText"] },
    { title: d["drv.landing.benefits.payTitle"], text: d["drv.landing.benefits.payText"] },
  ];
  const steps = [
    { title: d["drv.landing.steps.s1.title"], text: d["drv.landing.steps.s1.text"] },
    { title: d["drv.landing.steps.s2.title"], text: d["drv.landing.steps.s2.text"] },
    { title: d["drv.landing.steps.s3.title"], text: d["drv.landing.steps.s3.text"] },
    { title: d["drv.landing.steps.s4.title"], text: d["drv.landing.steps.s4.text"] },
  ];
  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.75rem" }}>
        <LanguageChip />
      </div>
      {/* Layar sambutan ala GoPartner (Andrea, 11 Des 2026): kartu
          sambutan jadi tampilan awal portal driver — logo, sapaan,
          tombol Login (utama) + Daftar jadi Mitra Driver (outline),
          catatan lanjutkan pendaftaran + lihat status. Daftar
          DIWAJIBKAN dulu: dashboard tidak ditautkan di sini, dan
          halaman dashboard/dokumen memang terkunci sesi (middleware).
          Identitas tetap biru Tinulung — bukan hijau/logo/ilustrasi
          Gojek. Konten rekrutmen (keuntungan, syarat, cara gabung)
          tetap ada di bawah kartu sambutan. */}
      <div className="hero" style={{ textAlign: "center" }}>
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

      <h2>{d["drv.landing.benefits.title"]}</h2>
      <div className="grid grid-2">
        {benefits.map((b) => (
          <div className="card" key={b.title}>
            <h3>{b.title}</h3>
            <p>{b.text}</p>
          </div>
        ))}
      </div>

      <h2>{d["drv.landing.docs.title"]}</h2>
      <div className="grid grid-2">
        {syarat.map((s) => (
          <div className="card" key={s.doc}>
            <h3>{s.doc} {s.optional && <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>{d["drv.landing.optional"]}</span>}</h3>
            <p>{s.note}</p>
          </div>
        ))}
      </div>

      <h2>{d["drv.landing.steps.title"]}</h2>
      <div className="steps">
        {steps.map((s) => (
          <div className="step" key={s.title}><div><h3>{s.title}</h3><p>{s.text}</p></div></div>
        ))}
      </div>

      <div className="card" style={{ marginTop: "1.5rem" }}>
        <h3 style={{ marginTop: 0 }}>{d["drv.landing.note.title"]}</h3>
        <p>{d["drv.landing.note.text"]}</p>
        <Link href="/daftar" className="btn">{d["drv.landing.note.cta"]}</Link>
      </div>
    </>
  );
}
