"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession } from "../../lib/dashboard";
import { PROMOS } from "../../lib/promos";
import { useLanguage } from "../../components/LanguageProvider";
import ServiceIcon from "../../components/ServiceIcon";

// Halaman "Promo buat kamu" pelanggan — kartu ringkasan voucher +
// daftar voucher, identitas biru Tinulung, tanpa merek/warna/teks/
// logo/aset aplikasi lain.
//
// DATA ASLI: 2 voucher Tinulung (Andrea, 10 Des 2026 18:46 WIB),
// didefinisikan di app/lib/promos.js — bukan tabel DB, bukan data
// contoh. Jumlah di kartu ringkasan = PROMOS.length (2). Chip filter
// tampil dan memfilter berdasarkan layanan voucher.
//
// "Maksimum potongan" voucher "Diskon 50%" HANYA ada di S&K
// detail voucher itu (di app/lib/promos.js) — tidak pernah tampil
// di banner/kartu (perintah Andrea). Kartu hanya memakai
// bannerTitle + badge + serviceLabel + validity.
//
// YANG SENGAJA TIDAK DIBANGUN: "Hadiah Harian" (reward harian),
// game berhadiah, paket langganan (pernah diusulkan, BELUM
// diputuskan Andrea), dan semua promo/banner bermerek aplikasi
// ojek lain beserta bank mitranya. ITEM 17 (11 Des 2026): pintu
// masuk produk yang belum ada DISEMBUNYIKAN — kartu "Langganan",
// tab "Paket yang dibeli"/"Beli paket", dan pill kode promo tidak
// lagi ditampilkan sampai produknya sungguhan ada (Andrea belum
// memutuskan paket/harga langganan dan belum ada kode promo yang
// berlaku; jangan karang keduanya). Voucher dipakai lewat tombol
// "Pakai", bukan kode. Halaman /dashboard/promo/kode tetap ada
// sebagai keadaan kosong yang jujur untuk tautan lama.
//
// PENERAPAN VOUCHER DI CHECKOUT (10 Des 2026, migrasi 016):
// tombol "Pakai" di sini membawa ke /pesan-cepat?promo=<id> (+
/// service bila filter layanan spesifik); wizard menerapkan
// voucher bila layak (harga dicoret + total setelah diskon) dan
// server menghitung ulang + menegakkan S&K saat order dibuat
// (POST /api/tinulung/orders + promo_id; pemakaian dicatat di
// tinulung_promo_redemptions). "Maks Rp7.000" voucher 50% tetap
// HANYA ada di S&K — tidak pernah tampil di banner/kartu.

// Chip filter layanan — tampil bila ada voucher.
const SERVICE_FILTERS = ["Semua", "T-Bike", "T-Car", "T-Delivere", "T-Mart", "T-Shop"];

export default function DashboardPromo() {
  const { lang, t } = useLanguage();
  const router = useRouter();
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

  // Voucher yang tampil setelah filter layanan.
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

      {/* Kartu ringkasan: jumlah voucher asli saja (ITEM 17 — sisi
          "Langganan" dan pill kode promo disembunyikan sampai
          produknya sungguhan ada). Bukan tombol: tidak ada tab lain
          untuk dituju. */}
      <div className="pr-summary">
        <div className="pr-summary-top">
          <div className="pr-summary-half" style={{ cursor: "default" }}>
            <span className="pr-sum-icon pr-sum-icon--peach" aria-hidden="true">
              <ServiceIcon name="percent" size={26} />
            </span>
            <span className="pr-sum-text">
              <span className="pr-sum-big">{t("dash.promo.summary.vouchers").replace("{n}", String(PROMOS.length))}</span>
              <span className="pr-sum-sub">{t("dash.promo.summary.use")}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Chip filter layanan — tampil karena ada voucher; memfilter
          kartu voucher berdasarkan layanan yang berlaku. */}
      {PROMOS.length > 0 && (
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
