"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession } from "../../lib/dashboard";
import { PROMOS } from "../../lib/promos";
import { useLanguage } from "../../components/LanguageProvider";
import ServiceIcon from "../../components/ServiceIcon";

// Halaman "Promo buat kamu" pelanggan — pola tata letak & alur
// halaman promo aplikasi ojek referensi (kartu ringkasan dua sisi
// + pill kode promo + tab Voucher / Paket yang dibeli / Beli paket),
// identitas biru Tinulung, tanpa merek/warna/teks/logo/aset
// aplikasi lain.
//
// DATA ASLI: 2 voucher Tinulung (Andrea, 10 Des 2026 18:46 WIB),
// didefinisikan di app/lib/promos.js — bukan tabel DB, bukan data
// contoh. Jumlah di kartu ringkasan = PROMOS.length (2). Tab
// Voucher menampilkan kedua kartu voucher; chip filter tampil dan
// memfilter berdasarkan layanan voucher.
//
// "Maksimum potongan" voucher "Diskon 50%" HANYA ada di S&K
// detail voucher itu (di app/lib/promos.js) — tidak pernah tampil
// di banner/kartu (perintah Andrea). Kartu hanya memakai
// bannerTitle + badge + serviceLabel + validity.
//
// YANG SENGAJA TIDAK DIBANGUN: "Hadiah Harian" (reward harian),
// game berhadiah, paket langganan (pernah diusulkan, BELUM
// diputuskan Andrea), dan semua promo/banner bermerek aplikasi
// ojek lain beserta bank mitranya. Halaman kode promo tetap belum
// punya kode yang berlaku — voucher dipakai lewat tombol "Pakai",
// bukan kode.
//
// PENERAPAN VOUCHER DI CHECKOUT (10 Des 2026, migrasi 016):
// tombol "Pakai" di sini membawa ke /pesan-cepat?promo=<id> (+
/// service bila filter layanan spesifik); wizard menerapkan
// voucher bila layak (harga dicoret + total setelah diskon) dan
// server menghitung ulang + menegakkan S&K saat order dibuat
// (POST /api/tinulung/orders + promo_id; pemakaian dicatat di
// tinulung_promo_redemptions). "Maks Rp7.000" voucher 50% tetap
// HANYA ada di S&K — tidak pernah tampil di banner/kartu.

const TABS = [
  { id: "voucher", label: "dash.promo.tab.voucher" },
  { id: "dibeli", label: "dash.promo.tab.bought" },
  { id: "beli", label: "dash.promo.tab.buy" },
];

// Chip filter layanan — tampil bila ada voucher.
const SERVICE_FILTERS = ["Semua", "T-Bike", "T-Car", "T-Delivere", "T-Mart", "T-Shop"];

export default function DashboardPromo() {
  const { lang, t } = useLanguage();
  const router = useRouter();
  const [tab, setTab] = useState("voucher");
  const [serviceFilter, setServiceFilter] = useState("Semua");
  // Voucher yang detail S&K-nya dibuka (null = tidak ada).
  const [detailId, setDetailId] = useState(null);
  // Teks promo: field *_en HANYA bila bahasa aktif English,
  // fallback teks Indonesia.
  const pv = (p, field) => (lang === "en" && p[`${field}_en`] ? p[`${field}_en`] : p[field]);

  useEffect(() => {
    if (!getSession()) {
      router.replace("/dashboard/masuk");
    }
  }, [router]);

  // Ganti tab: filter layanan kembali ke "Semua".
  function changeTab(id) {
    setTab(id);
    setServiceFilter("Semua");
  }

  // Voucher yang tampil di tab Voucher setelah filter layanan.
  const visiblePromos = PROMOS.filter(
    (v) => serviceFilter === "Semua" || v.services.includes(serviceFilter),
  );

  // Tautan "Pakai" voucher -> wizard dengan voucher terpilih. Bila
  // filter layanan sedang spesifik, sertakan kelompok layanannya
  // supaya wizard dibuka di layanan yang vouchernya berlaku.
  const SERVICE_GROUP = {
    "T-Bike": "motor",
    "T-Car": "hemat",
    "T-Delivere": "dmotor",
    "T-Mart": "tmart",
    "T-Shop": "tshop",
  };
  function pakaiHref(voucherId) {
    const group = SERVICE_GROUP[serviceFilter];
    const q = new URLSearchParams({ promo: voucherId });
    if (group) q.set("service", group);
    return `/pesan-cepat?${q.toString()}`;
  }

  const detail = PROMOS.find((v) => v.id === detailId) || null;

  return (
    <div className="pr-page">
      <div className="pr-head">
        <Link href="/dashboard/profil" className="pr-back" aria-label={t("dash.promo.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="pr-title">{t("dash.promo.title")}</h1>
      </div>

      {/* Kartu ringkasan: kiri = jumlah voucher asli, kanan =
          Langganan -> tab Beli paket. Di bawahnya pill kode promo. */}
      <div className="pr-summary">
        <div className="pr-summary-top">
          <button type="button" className="pr-summary-half" onClick={() => changeTab("voucher")}>
            <span className="pr-sum-icon pr-sum-icon--peach" aria-hidden="true">
              <ServiceIcon name="percent" size={26} />
            </span>
            <span className="pr-sum-text">
              <span className="pr-sum-big">{t("dash.promo.summary.vouchers").replace("{n}", String(PROMOS.length))}</span>
              <span className="pr-sum-sub">{t("dash.promo.summary.use")}</span>
            </span>
          </button>
          <span className="pr-summary-div" aria-hidden="true" />
          <button type="button" className="pr-summary-half" onClick={() => changeTab("beli")}>
            <span className="pr-sum-icon pr-sum-icon--blue" aria-hidden="true">
              <ServiceIcon name="box" size={26} />
            </span>
            <span className="pr-sum-text">
              <span className="pr-sum-big">{t("dash.promo.summary.sub")}</span>
              <span className="pr-sum-sub">{t("dash.promo.summary.buy")}</span>
            </span>
          </button>
        </div>
        <Link href="/dashboard/promo/kode" className="pr-code-pill">
          <span className="pr-code-badge" aria-hidden="true">
            <ServiceIcon name="percent" size={18} />
          </span>
          <span className="pr-code-pill-text">{t("dash.promo.codePill")}</span>
          <ServiceIcon name="chevron" size={20} className="pr-code-pill-chevron" />
        </Link>
      </div>

      <div className="act-tabs" role="tablist" aria-label={t("dash.promo.tabsLabel")}>
        {TABS.map((tb) => (
          <button
            key={tb.id}
            type="button"
            role="tab"
            aria-selected={tab === tb.id}
            className={tab === tb.id ? "active" : ""}
            onClick={() => changeTab(tb.id)}
          >
            {t(tb.label)}
          </button>
        ))}
      </div>

      {/* Chip filter layanan — tampil karena ada voucher; memfilter
          kartu voucher berdasarkan layanan yang berlaku. */}
      {tab === "voucher" && PROMOS.length > 0 && (
        <div className="act-filters">
          {SERVICE_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              className={`act-chip${serviceFilter === s ? " active" : ""}`}
              aria-pressed={serviceFilter === s}
              onClick={() => setServiceFilter(s)}
            >
              {s === "Semua" ? t("dash.promo.service.all") : s}
            </button>
          ))}
        </div>
      )}

      {tab === "voucher" && (
        <>
          {visiblePromos.length === 0 ? (
            <div className="pr-empty">
              <p className="pr-empty-title">{t("dash.promo.emptyFilter.title")}</p>
              <p className="pr-empty-sub">{t("dash.promo.emptyFilter.sub")}</p>
              <button type="button" className="btn" onClick={() => setServiceFilter("Semua")}>{t("dash.promo.emptyFilter.btn")}</button>
            </div>
          ) : (
            visiblePromos.map((v) => (
              <article key={v.id} className="pr-voucher" onClick={() => setDetailId(v.id)}>
                <div className="pr-voucher-banner">
                  {pv(v, "badge") && <span className="pr-voucher-badge">{pv(v, "badge")}</span>}
                  <p className="pr-voucher-disc">{pv(v, "bannerTitle")}</p>
                </div>
                <div className="pr-voucher-body">
                  <div className="pr-voucher-meta">
                    <p className="pr-voucher-services">{pv(v, "serviceLabel")}</p>
                    <p className="pr-voucher-validity">
                      <ServiceIcon name="calendar" size={16} />
                      {pv(v, "validity")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn pr-voucher-pakai"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetailId(v.id);
                    }}
                  >
                    {t("dash.promo.use")}
                  </button>
                </div>
              </article>
            ))
          )}
        </>
      )}

      {tab === "dibeli" && (
        <div className="pr-empty">
          {/* Ilustrasi keadaan kosong buatan sendiri (piring + garpu +
              sendok + kotak makanan, biru Tinulung) — bukan ilustrasi
              aplikasi lain. */}
          <svg className="pr-empty-art" width="220" height="140" viewBox="0 0 220 140" aria-hidden="true">
            <rect x="10" y="15" width="200" height="110" rx="24" fill="#eaf3ff" />
            <ellipse cx="75" cy="92" rx="38" ry="12" fill="#ffffff" stroke="#1b9bff" strokeWidth="3" />
            <ellipse cx="75" cy="90" rx="24" ry="7" fill="none" stroke="#1b9bff" strokeWidth="2" />
            <path d="M128 78v34" stroke="#274ba7" strokeWidth="4" strokeLinecap="round" />
            <path d="M121 78v-10M128 78v-12M135 78v-10" stroke="#274ba7" strokeWidth="4" strokeLinecap="round" />
            <ellipse cx="155" cy="66" rx="9" ry="12" fill="#ffffff" stroke="#274ba7" strokeWidth="3" />
            <path d="M155 78v30" stroke="#274ba7" strokeWidth="4" strokeLinecap="round" />
            <rect x="118" y="28" width="56" height="52" rx="8" fill="#f59e0b" />
            <rect x="118" y="28" width="56" height="14" rx="7" fill="#d97706" />
            <path d="M146 42v38" stroke="#ffffff" strokeWidth="3" />
            <circle cx="146" cy="60" r="11" fill="#ffffff" />
            <text x="146" y="65" textAnchor="middle" fontSize="14" fontWeight="800" fill="#274ba7">%</text>
          </svg>
          <p className="pr-empty-title">{t("dash.promo.emptyBought.title")}</p>
          <p className="pr-empty-sub">{t("dash.promo.emptyBought.sub")}</p>
          <button type="button" className="btn" onClick={() => changeTab("beli")}>{t("dash.promo.emptyBought.btn")}</button>
        </div>
      )}

      {tab === "beli" && (
        <div className="pr-empty">
          <p className="pr-empty-title">{t("dash.promo.emptyBuy.title")}</p>
          <p className="pr-empty-sub">{t("dash.promo.emptyBuy.sub")}</p>
          <button type="button" className="btn" onClick={() => changeTab("voucher")}>{t("dash.promo.emptyBuy.btn")}</button>
        </div>
      )}

      {/* Detail voucher (bottom sheet, pola .qo-overlay/.qo-dialog
          yang sama seperti dialog penumpang): S&K lengkap voucher
          yang diklik + tombol "Pakai" -> /pesan-cepat. */}
      {detail && (
        <div className="qo-overlay" onClick={() => setDetailId(null)}>
          <div
            className="qo-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("dash.promo.detail.aria").replace("{title}", lang === "en" ? (detail.title_en || detail.title) : detail.title)}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="qo-sheet-handle" aria-hidden="true" />
            <button type="button" className="qo-dialog-x" onClick={() => setDetailId(null)} aria-label={t("dash.common.close")}>✕</button>
            <div className="pr-detail-banner">
              {pv(detail, "badge") && <span className="pr-voucher-badge">{pv(detail, "badge")}</span>}
              <p className="pr-voucher-disc">{pv(detail, "bannerTitle")}</p>
            </div>
            <h2 className="qo-sheet-title">{lang === "en" ? (detail.title_en || detail.title) : detail.title}</h2>
            <p className="pr-detail-meta">{t("dash.promo.detail.applies")}{pv(detail, "serviceLabel")}</p>
            <p className="pr-detail-meta">
              <ServiceIcon name="calendar" size={16} />
              {pv(detail, "validity")}
            </p>
            <h3 className="pr-detail-label">{t("dash.promo.detail.terms")}</h3>
            <ol className="pr-detail-terms">
              {(lang === "en" && detail.terms_en ? detail.terms_en : detail.terms).map((term, i) => (
                <li key={i}>{term}</li>
              ))}
            </ol>
            <Link className="btn pr-detail-pakai" href={pakaiHref(detail.id)} onClick={() => setDetailId(null)}>
              {t("dash.promo.use")}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
