"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { getSession } from "../../lib/dashboard";
import { apiFetch, customerHeaders } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import ServiceIcon, { PastelServiceIcon } from "../../components/ServiceIcon";

// Halaman "Semua layanan" dalam aplikasi (penyelarasan Figma,
// Kelompok C, 11 Des 2026) — tujuan ubin "Lainnya" di Beranda.
// Murni tampilan/navigasi: semua ubin/baris menaut wizard atau
// halaman nyata yang sudah ada, tidak ada alur/hitungan baru.
//
// Grid "Layanan utama" = 6 layanan (kunci ?service= sama persis
// dengan ubin Beranda / TILE_GROUPS QuickOrder) + Promo + Poin.
// Baris "Layanan lainnya": T-Delivere Pickup & Truck memakai
// ?service=dmotor&svc=<varian persis> (?svc= divalidasi terhadap
// SERVICES di app/pesan-cepat/page.jsx; dpickup = Pickup,
// dcde = Engkel/CDE sebagai truk pertama), Kalkulator Tarif dan
// Wilayah Layanan ke halaman publiknya, Bantuan & Laporan ke
// /tanya-jawab (HelpCenter: Bantuan + Laporan saya).
//
// Poin ASLI dari GET /api/tinulung/points (pola Dompet/Beranda:
// points_balance). Belum masuk -> kartu poin jadi ajakan masuk
// (pola kartu saldo Beranda), API gagal -> catatan jujur; tidak
// pernah menampilkan angka poin contoh. Halaman ini sendiri tidak
// memaksa redirect tamu (beda dari Dompet/Promo) supaya ajakan
// masuk itu terlihat; tujuan yang butuh sesi (Promo, Dompet)
// tetap mengalihkan tamu sendiri seperti sebelumnya.
//
// Menu bawah: tampil untuk yang sudah masuk (logika BottomNav
// sendiri, tidak diubah). Tidak ada tab yang aktif di halaman ini
// — /dashboard/layanan tidak termasuk pemetaan aktif BottomNav
// (bukan Profil/Keamanan/Alamat), jadi tidak ada tab yang menyala;
// itu keputusan sadar, bukan kelalaian.
//
// CSS: tanpa kelas baru (features.css hampir penuh + paralel) —
// memakai .pr-head/.pr-back/.pr-title (header Promo), .hb-grid/
// .hb-tile/.hb-tile-name (grid pastel Beranda), .card/.pf-card/
// .pf-row (baris Profil), dan style inline variabel tema
// (--ink/--muted/--line/--grad1/--grad2) untuk sisanya, terbaca
// di tema terang + malam.

// Ubin layanan utama — label layanan tidak diterjemahkan (kontrak
// i18n dashboard); Promo/Poin memakai kunci kamus.
const MAIN_TILES = [
  { key: "bike", label: "T-Bike", icon: "motor", tone: "blue", href: "/pesan-cepat?service=motor" },
  { key: "car", label: "T-Car", icon: "car", tone: "sky", href: "/pesan-cepat?service=hemat" },
  { key: "delivere", label: "T-Delivere", icon: "box", tone: "violet", href: "/pesan-cepat?service=dmotor" },
  { key: "food", label: "T-Food", icon: "food", tone: "peach", href: "/pesan-cepat?service=tfood" },
  { key: "mart", label: "T-Mart", icon: "store", tone: "teal", href: "/pesan-cepat?service=tmart" },
  { key: "shop", label: "T-Shop", icon: "bag", tone: "pink", href: "/pesan-cepat?service=tshop" },
  { key: "promo", labelKey: "dash.services.promo", icon: "percent", tone: "yellow", href: "/dashboard/promo" },
  { key: "points", labelKey: "dash.services.points", icon: "star", tone: "yellow", href: "/dashboard/dompet#tukar-poin" },
];

// Baris layanan lainnya — semua tujuan nyata yang sudah ada.
const OTHER_ROWS = [
  {
    key: "pickup",
    labelKey: "dash.services.pickup",
    subKey: "dash.services.pickupSub",
    icon: "truck",
    tone: "violet",
    href: "/pesan-cepat?service=dmotor&svc=dpickup",
  },
  {
    key: "truck",
    labelKey: "dash.services.truck",
    subKey: "dash.services.truckSub",
    icon: "truck",
    tone: "blue",
    href: "/pesan-cepat?service=dmotor&svc=dcde",
  },
  {
    key: "calculator",
    labelKey: "dash.services.calculator",
    subKey: "dash.services.calculatorSub",
    icon: "receipt",
    tone: "gray",
    href: "/kalkulator-tarif",
  },
  {
    key: "area",
    labelKey: "dash.services.area",
    subKey: "dash.services.areaSub",
    icon: "pin",
    tone: "teal",
    href: "/wilayah-layanan",
  },
  {
    key: "help",
    labelKey: "dash.services.help",
    subKey: "dash.services.helpSub",
    icon: "help",
    tone: "peach",
    href: "/tanya-jawab",
  },
];

const sectionTitleStyle = {
  margin: "1.5rem 0 0.9rem",
  fontSize: "1.05rem",
  fontWeight: 800,
  color: "var(--ink)",
};

export default function DashboardLayanan() {
  const { lang, t } = useLanguage();
  // null = sesi belum terbaca; false = tamu; true = sudah masuk.
  const [loggedIn, setLoggedIn] = useState(null);
  // Poin (GET /points): null = belum dimuat / gagal — jangan tampilkan 0.
  const [points, setPoints] = useState(null);
  const [pointsLoading, setPointsLoading] = useState(false);
  const [pointsError, setPointsError] = useState(false);

  useEffect(() => {
    if (!getSession()) {
      setLoggedIn(false);
      return;
    }
    setLoggedIn(true);
    setPointsLoading(true);
    let cancelled = false;
    apiFetch("/points", { headers: customerHeaders() }).then((r) => {
      if (cancelled) return;
      setPointsLoading(false);
      if (r.ok && typeof r.data?.points_balance === "number") {
        setPoints(r.data.points_balance);
      } else {
        setPoints(null);
        setPointsError(true);
      }
    });
    return () => { cancelled = true; };
  }, []);

  const numLocale = lang === "en" ? "en-US" : "id-ID";

  return (
    <div className="pr-page">
      <div className="pr-head">
        <Link href="/beranda" className="pr-back" aria-label={t("dash.services.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="pr-title">{t("dash.services.title")}</h1>
      </div>

      {/* Layanan utama: grid 4 kolom ubin pastel (kelas Beranda). */}
      <h2 style={{ ...sectionTitleStyle, marginTop: "1.25rem" }}>{t("dash.services.main")}</h2>
      <div className="hb-grid">
        {MAIN_TILES.map((tile) => (
          <Link key={tile.key} className="hb-tile" href={tile.href}>
            <PastelServiceIcon name={tile.icon} tone={tile.tone} size={28} />
            <span className="hb-tile-name">{tile.label || t(tile.labelKey)}</span>
          </Link>
        ))}
      </div>

      {/* Layanan lainnya: baris kartu pola Profil + ubin pastel. */}
      <h2 style={sectionTitleStyle}>{t("dash.services.other")}</h2>
      <div className="card pf-card">
        {OTHER_ROWS.map((row) => (
          <Link key={row.key} className="pf-row" href={row.href}>
            <PastelServiceIcon name={row.icon} tone={row.tone} size={26} />
            <span className="pf-row-label">
              <span style={{ display: "block", lineHeight: 1.3 }}>{t(row.labelKey)}</span>
              <span
                style={{
                  display: "block",
                  marginTop: "0.15rem",
                  fontSize: "0.85rem",
                  fontWeight: 500,
                  color: "var(--muted)",
                  lineHeight: 1.35,
                }}
              >
                {t(row.subKey)}
              </span>
            </span>
            <span className="pf-row-chevron" aria-hidden="true">
              <ServiceIcon name="chevron" size={20} />
            </span>
          </Link>
        ))}
      </div>

      {/* Kartu Poin Tinulung gradasi biru — poin asli GET /points.
          Tamu -> ajakan masuk; gagal -> catatan jujur; tidak ada
          angka contoh. Seluruh kartu menaut Tukar Poin di Dompet
          (tamu: ke halaman masuk). */}
      <h2 style={sectionTitleStyle}>{t("dash.services.pointsCard.title")}</h2>
      <Link
        href={loggedIn ? "/dashboard/dompet#tukar-poin" : "/masuk"}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.9rem",
          padding: "1.1rem 1.25rem",
          borderRadius: "24px",
          color: "#fff",
          background: "linear-gradient(120deg, var(--grad1), var(--grad2))",
          boxShadow: "0 8px 22px rgba(39, 75, 167, 0.3)",
          textDecoration: "none",
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: "52px",
            height: "52px",
            borderRadius: "16px",
            flex: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(255, 255, 255, 0.2)",
          }}
        >
          <ServiceIcon name="star" size={28} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          {loggedIn && points !== null ? (
            <span style={{ display: "block", fontSize: "1.35rem", fontWeight: 800, lineHeight: 1.2 }}>
              {t("dash.services.pointsCard.balance").replace("{points}", points.toLocaleString(numLocale))}
            </span>
          ) : loggedIn && pointsLoading ? (
            <span style={{ display: "block", fontSize: "1.05rem", fontWeight: 800, lineHeight: 1.3 }}>
              {t("dash.services.pointsCard.loading")}
            </span>
          ) : loggedIn && pointsError ? (
            <span style={{ display: "block", fontSize: "1.05rem", fontWeight: 800, lineHeight: 1.3 }}>
              {t("dash.services.pointsCard.error")}
            </span>
          ) : (
            <span style={{ display: "block", fontSize: "1.05rem", fontWeight: 800, lineHeight: 1.3 }}>
              {t("dash.services.pointsCard.guest")}
            </span>
          )}
          <span
            style={{
              display: "block",
              marginTop: "0.2rem",
              fontSize: "0.85rem",
              color: "rgba(255, 255, 255, 0.92)",
              lineHeight: 1.4,
            }}
          >
            {t("dash.services.pointsCard.rule")}
          </span>
        </span>
        <span
          style={{
            flex: "none",
            background: "#fff",
            color: "#274ba7",
            fontWeight: 800,
            fontSize: "0.85rem",
            borderRadius: "999px",
            padding: "0.45rem 0.9rem",
            whiteSpace: "nowrap",
          }}
        >
          {loggedIn ? t("dash.services.pointsCard.cta") : t("dash.services.pointsCard.guestCta")}
        </span>
      </Link>
    </div>
  );
}
