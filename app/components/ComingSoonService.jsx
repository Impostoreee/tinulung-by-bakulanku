// Halaman gerbang Coming Soon layanan customer (1 Jan 2027,
// Diioskyy): rute langsung layanan selain T-Bike/T-Car
// (/t-delivere/**, /t-food/**, /pesan-cepat layanan tertutup)
// menampilkan halaman abu-abu ini, bukan UI order. Page/komponen
// layanan di bawahnya tidak dihapus — gerbang layout/page yang
// memutuskan, jadi membuka lagi cukup menghapus flag comingSoon
// di app/lib/services-public.js.
import Link from "next/link";
import ServiceIcon from "./ServiceIcon";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";

const SERVICE_ICON = {
  "T-Delivere": "box",
  "T-Food": "food",
  "T-Mart": "store",
  "T-Shop": "bag",
};

export default async function ComingSoonService({ serviceName }) {
  const lang = await getServerLang();
  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1.5rem 1.25rem",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 420,
          textAlign: "center",
          border: "1px solid var(--line, #e5e7eb)",
          borderRadius: 20,
          padding: "2rem 1.5rem",
        }}
      >
        {/* Blok layanan abu-abu; tombol aksi di bawahnya tetap normal. */}
        <div className="svc-coming-soon">
        <div
          aria-hidden="true"
          style={{
            width: 72,
            height: 72,
            margin: "0 auto 1rem",
            borderRadius: "50%",
            background: "var(--surface-muted, #f3f4f6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--muted, #6b7280)",
          }}
        >
          <ServiceIcon name={SERVICE_ICON[serviceName] || "box"} size={34} />
        </div>
        <h1 style={{ margin: "0 0 0.25rem", fontSize: "1.5rem" }}>{serviceName}</h1>
        <p className="svc-soon-label" style={{ fontSize: "0.85rem", margin: "0 0 0.75rem" }}>
          {t(lang, "home.soon")}
        </p>
        <p style={{ margin: "0 0 1.5rem", color: "var(--muted, #6b7280)", lineHeight: 1.55 }}>
          {t(lang, "home.comingSoonBody").replace("{service}", serviceName)}
        </p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
          <Link
            href="/t-bike"
            style={{
              display: "block",
              padding: "0.85rem 1rem",
              borderRadius: 999,
              background: "#111827",
              color: "#fff",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            {t(lang, "home.bookBike")}
          </Link>
          <Link
            href="/t-bike?tab=car"
            style={{
              display: "block",
              padding: "0.85rem 1rem",
              borderRadius: 999,
              border: "1.5px solid var(--line, #e5e7eb)",
              color: "inherit",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            {t(lang, "home.bookCar")}
          </Link>
          <Link
            href="/beranda"
            style={{
              display: "block",
              padding: "0.6rem 1rem",
              color: "var(--muted, #6b7280)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            {t(lang, "home.comingSoonBack")}
          </Link>
        </div>
      </div>
    </main>
  );
}
