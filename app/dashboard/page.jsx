"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { SERVICES_PUBLIC, rupiah, REGIONS } from "../lib/services-public";
import { useFareQuotes, quoteKey } from "../lib/fare-quote-client";

import { getSession } from "../lib/dashboard";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { useLanguage } from "../components/LanguageProvider";
import ServiceIcon from "../components/ServiceIcon";

// Katalog publik tanpa rumus tarif (temuan audit 8); harga contoh
// 5 km dari fare-quote server.
const SERVICES = SERVICES_PUBLIC.filter((s) => !s.tierOnly);

// Ikon SVG per layanan (bukan emoji).
const SERVICE_ICON = {
  motor: "motor",
  hemat: "car",
  xl: "car",
  dmotor: "box",
  dmobil: "box",
  tfood: "food",
};

// Id varian -> kelompok ubin wizard /pesan-cepat (sama seperti
// TILE_GROUPS QuickOrder): ubin layanan membuka wizard asli dengan
// kelompok + varian persis terbawa (?service=<kelompok>&svc=<id>).
const TILE_GROUP = {
  motor: "motor", bike_comfort: "motor",
  hemat: "hemat", xl: "hemat",
  dmotor: "dmotor", dmobil: "dmotor", dhemat: "dmotor",
  dpickup: "dmotor", dbox: "dmotor", dvan: "dmotor",
  dcde: "dmotor", dcdd: "dmotor", dfuso: "dmotor",
  tmart: "tmart", tshop: "tshop", tfood: "tfood",
};

// Beranda dashboard pelanggan: kartu Saldo Bakulanku × Tinulung, tombol
// Top Up dan Pesan Sekarang, layanan tersedia, dan peta wilayah
// Karesidenan Madiun (6 daerah). Saldo dibaca dari server
// (GET /wallet, jalur yang sama dengan Beranda/Dompet) — TIDAK dari
// localStorage. Pemesanan hanya lewat wizard /pesan-cepat; form order
// lokal lama (order palsu) sudah dihapus (Paket A #1/#7, 11 Des 2026).
export default function DashboardHome() {
  const router = useRouter();
  const { t } = useLanguage();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(null);
  // null = saldo server sedang dimuat; "error" = gagal dimuat (tampil
  // catatan jujur, tanpa angka lokal); number = saldo asli dari server.
  const [balance, setBalance] = useState(null);
  const { quotes: fareQuotes } = useFareQuotes(SERVICES.map((s) => ({ service: s.id, km: 5 })));

  useEffect(() => {
    const s = getSession();
    if (!s) { router.replace("/dashboard/masuk"); return; }
    setSession(s);
    setReady(true);
    let cancelled = false;
    apiFetch("/wallet", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      const v = r.ok ? (r.data?.balance ?? r.data?.saldo) : null;
      if (typeof v === "number" && v >= 0) setBalance(v);
      else setBalance("error");
    });
    return () => { cancelled = true; };
  }, [router]);

  if (!ready) return <p>{t("order.dashLoading")}</p>;

  return (
    <>
      <h1>{t("order.dashHello").replace("{name}", session.name)}</h1>
      <p className="lead">{t("order.dashWelcome")}</p>
      {/* Kartu saldo ala GoPay: navy gelap, saldo putih besar, aksi pill. */}
      <div className="wallet-hero">
        <p className="wallet-hero-label">
          <ServiceIcon name="wallet" size={22} /> Saldo Bakulanku
        </p>
        {balance === null && (
          <p className="wallet-balance wallet-balance--text">{t("order.dashWalletLoading")}</p>
        )}
        {balance === "error" && (
          <p className="wallet-balance wallet-balance--text" role="alert">{t("order.dashWalletError")}</p>
        )}
        {typeof balance === "number" && (
          <p className="wallet-balance">{rupiah(balance)}</p>
        )}
        <p className="wallet-hero-sub">{t("order.dashWalletSub")}</p>
        <div className="wallet-hero-actions">
          <Link className="btn btn-light" href="/dashboard/dompet">{t("order.dashTopUp")}</Link>
          <Link className="btn btn-outline-light" href="/dashboard/dompet#riwayat">{t("order.dashHistory")}</Link>
        </div>
      </div>
      <h2>{t("order.dashServices")}</h2>
      <div className="svc-list">
        {SERVICES.map((s) => {
          const inner = (
            <>
              <span className="svc-row-icon tint-blue"><ServiceIcon name={SERVICE_ICON[s.id]} size={26} /></span>
              <span className="svc-row-body">
                <span className="svc-row-name">{s.name}</span>
                <span className="svc-row-variant">{t(`home.variant.${s.id}`)}</span>
              </span>
              <span className="svc-row-price">{s.comingSoon ? t("home.soon") : fareQuotes.get(quoteKey(s.id, 5))?.available ? <>{t("order.dashFrom").replace("{amount}", rupiah(fareQuotes.get(quoteKey(s.id, 5)).totalWithAppFee))}<small>{t("order.dashFromDistance")}</small></> : <small>{t("home.fareQuoteLoading")}</small>}</span>
              {!s.comingSoon && <span className="svc-row-chev"><ServiceIcon name="chevron" size={22} /></span>}
            </>
          );
          // Coming Soon (selain T-Bike/T-Car): abu-abu, bukan tautan.
          return s.comingSoon ? (
            <div className="svc-row svc-coming-soon" key={s.id} aria-disabled="true" aria-label={`${s.name} — ${t("home.soon")}`}>{inner}</div>
          ) : (
            <Link className="svc-row" key={s.id} href={`/pesan-cepat?service=${TILE_GROUP[s.id] || "motor"}&svc=${s.id}`}>{inner}</Link>
          );
        })}
      </div>
      <h2>{t("order.dashQuick")}</h2>
      {/* Form order lokal lama dihapus (order palsu tanpa API): pesan
          hanya lewat wizard asli /pesan-cepat. */}
      <Link className="ui-cta" href="/pesan-cepat">
        <span className="ui-cta-main"><span className="ui-cta-label">{t("home.bookNow")}</span></span>
        <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
      </Link>
      <h2>{t("order.dashRegionTitle")}</h2>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
        {REGIONS.map((r) => (
          <div className="card" key={r.name}><strong>{r.name}</strong><p style={{ fontSize: "0.9rem" }}>{r.desc}</p></div>
        ))}
      </div>
      {/* Informasi (Kelompok F, 11 Des 2026): topbar/drawer web lama
          tidak lagi tampil di rute dalam aplikasi, jadi jalan ke
          halaman info publik disediakan sebagai baris daftar pola
          referensi di sini (Tarif/Wilayah/Bantuan juga ada di
          Beranda -> Lainnya; FAQ/Ketentuan/Privasi juga di Profil). */}
      <h2>{t("common.nav.info")}</h2>
      <div className="ui-card dash-info-card">
        <div className="ui-list">
          {[
            { href: "/layanan", label: "common.nav.services", icon: "grid", tone: "blue" },
            { href: "/kalkulator-tarif", label: "common.nav.fareCalculator", icon: "receipt", tone: "sky" },
            { href: "/wilayah-layanan", label: "common.nav.serviceArea", icon: "pin", tone: "teal" },
            { href: "/cara-pesan", label: "common.nav.howToOrder", icon: "check", tone: "violet" },
            { href: "/tanya-jawab", label: "common.nav.faq", icon: "help", tone: "yellow" },
          ].map((r) => (
            <Link className="ui-row" key={r.href} href={r.href}>
              <span className={`ui-tile ui-tile--${r.tone}`} aria-hidden="true">
                <ServiceIcon name={r.icon} size={22} />
              </span>
              <span className="ui-row-main">
                <span className="ui-row-title">{t(r.label)}</span>
              </span>
              <span className="ui-row-chevron" aria-hidden="true">
                <ServiceIcon name="chevron" size={20} />
              </span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
