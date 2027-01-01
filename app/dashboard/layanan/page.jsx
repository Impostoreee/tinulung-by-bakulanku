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
// Baris "Layanan lainnya": T-Delivere Pickup & Truck tampil
// Coming Soon abu-abu sejak 1 Jan 2027 (tidak menaut), Kalkulator
// Tarif dan Wilayah Layanan ke halaman publiknya, Bantuan &
// Laporan ke /tanya-jawab (HelpCenter: Bantuan + Laporan saya).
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
// CSS: kelas .wz-all-* di app/ui-wizard.css (token fondasi
// ui-reference: radius kartu 16, hairline, bayangan, ubin pastel
// 46px baris / 56px grid, judul bagian 1rem) di atas pola dasar
// .pr-head (header) + .hb-grid (grid Beranda); pengetatan pola
// pratinjau (label ubin 11px, baris 64px, antar-bagian 16-20px)
// ditimpa di akhir app/ui-reference.css (.wz-all .wz-all-*);
// terbaca di tema terang + malam, target sentuh >= 44px.

// Ubin layanan utama — label layanan tidak diterjemahkan (kontrak
// i18n dashboard); Promo/Poin memakai kunci kamus.
// Sejak 1 Jan 2027 (Diioskyy) fokus sementara hanya T-Bike/T-Car:
// T-Delivere, T-Food, T-Mart, T-Shop tampil abu-abu berlabel
// "Coming Soon" dan tidak bisa diklik. Promo/Poin bukan layanan,
// tetap normal.
const MAIN_TILES = [
  { key: "bike", label: "T-Bike", icon: "motor", tone: "blue", href: "/t-bike" },
  { key: "car", label: "T-Car", icon: "car", tone: "sky", href: "/t-bike?tab=car" },
  { key: "delivere", label: "T-Delivere", icon: "box", tone: "violet", comingSoon: true },
  { key: "food", label: "T-Food", icon: "food", tone: "peach", comingSoon: true },
  { key: "mart", label: "T-Mart", icon: "store", tone: "teal", comingSoon: true },
  { key: "shop", label: "T-Shop", icon: "bag", tone: "pink", comingSoon: true },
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
    comingSoon: true,
  },
  {
    key: "truck",
    labelKey: "dash.services.truck",
    subKey: "dash.services.truckSub",
    icon: "truck",
    tone: "blue",
    comingSoon: true,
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
    <div className="pr-page wz-all">
      <div className="pr-head wz-all-head">
        <Link href="/beranda" className="pr-back wz-all-back" aria-label={t("dash.services.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="pr-title ui-screen-title">{t("dash.services.title")}</h1>
      </div>

      {/* Layanan utama: grid 4 kolom ubin pastel (kelas Beranda). */}
      <h2 className="ui-section-title wz-all-sec wz-all-sec--first">{t("dash.services.main")}</h2>
      <div className="hb-grid wz-all-grid">
        {MAIN_TILES.map((tile) => tile.comingSoon ? (
          <div key={tile.key} className="hb-tile wz-all-tile svc-coming-soon" aria-disabled="true" aria-label={`${tile.label} — ${t("home.soon")}`}>
            <PastelServiceIcon name={tile.icon} tone={tile.tone} size={26} />
            <span className="hb-tile-name wz-all-tile-name">{tile.label}</span>
            <span className="svc-soon-label">{t("home.soon")}</span>
          </div>
        ) : (
          <Link key={tile.key} className="hb-tile wz-all-tile" href={tile.href}>
            <PastelServiceIcon name={tile.icon} tone={tile.tone} size={26} />
            <span className="hb-tile-name wz-all-tile-name">{tile.label || t(tile.labelKey)}</span>
          </Link>
        ))}
      </div>

      {/* Layanan lainnya: baris kartu pola Profil + ubin pastel. */}
      <h2 className="ui-section-title wz-all-sec">{t("dash.services.other")}</h2>
      <div className="wz-all-list">
        {OTHER_ROWS.map((row) => row.comingSoon ? (
          <div key={row.key} className="wz-all-row svc-coming-soon" aria-disabled="true" aria-label={`${t(row.labelKey)} — ${t("home.soon")}`}>
            <PastelServiceIcon name={row.icon} tone={row.tone} size={24} />
            <span className="wz-all-row-main">
              <span className="wz-all-row-title">{t(row.labelKey)}</span>
              <span className="wz-all-row-sub">{t(row.subKey)}</span>
            </span>
            <span className="svc-soon-label">{t("home.soon")}</span>
          </div>
        ) : (
          <Link key={row.key} className="wz-all-row" href={row.href}>
            <PastelServiceIcon name={row.icon} tone={row.tone} size={24} />
            <span className="wz-all-row-main">
              <span className="wz-all-row-title">{t(row.labelKey)}</span>
              <span className="wz-all-row-sub">{t(row.subKey)}</span>
            </span>
            <span className="wz-all-chevron" aria-hidden="true">
              <ServiceIcon name="chevron" size={20} />
            </span>
          </Link>
        ))}
      </div>

      {/* Kartu Poin Tinulung gradasi biru — poin asli GET /points.
          Tamu -> ajakan masuk; gagal -> catatan jujur; tidak ada
          angka contoh. Seluruh kartu menaut Tukar Poin di Dompet
          (tamu: ke halaman masuk). */}
      <h2 className="ui-section-title wz-all-sec">{t("dash.services.pointsCard.title")}</h2>
      <Link
        href={loggedIn ? "/dashboard/dompet#tukar-poin" : "/masuk"}
        className="wz-all-points"
      >
        <span className="wz-all-points-icon" aria-hidden="true">
          <ServiceIcon name="star" size={24} />
        </span>
        <span className="wz-all-points-main">
          {loggedIn && points !== null ? (
            <span className="wz-all-points-big">
              {t("dash.services.pointsCard.balance").replace("{points}", points.toLocaleString(numLocale))}
            </span>
          ) : loggedIn && pointsLoading ? (
            <span className="wz-all-points-mid">
              {t("dash.services.pointsCard.loading")}
            </span>
          ) : loggedIn && pointsError ? (
            <span className="wz-all-points-mid">
              {t("dash.services.pointsCard.error")}
            </span>
          ) : (
            <span className="wz-all-points-mid">
              {t("dash.services.pointsCard.guest")}
            </span>
          )}
          <span className="wz-all-points-rule">
            {t("dash.services.pointsCard.rule")}
          </span>
        </span>
        <span className="wz-all-points-cta">
          {loggedIn ? t("dash.services.pointsCard.cta") : t("dash.services.pointsCard.guestCta")}
        </span>
      </Link>
    </div>
  );
}
