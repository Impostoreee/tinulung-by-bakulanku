"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession } from "../../lib/dashboard";
import { PROMOS } from "../../lib/promos";
import { rupiah } from "../../lib/services-public";
import { apiFetch, customerHeaders } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import ServiceIcon from "../../components/ServiceIcon";

// Halaman "Promo buat kamu" pelanggan — daftar voucher, identitas
// biru Tinulung, tanpa merek/warna/teks/logo/aset aplikasi lain.
//
// DATA ASLI: 2 voucher Tinulung (Andrea, 10 Des 2026 18:46 WIB),
// didefinisikan di app/lib/promos.js — bukan tabel DB, bukan data
// contoh. Jumlah di kartu ringkasan = PROMOS.length (2). Urutan layar pola pratinjau: carousel banner (2 slide voucher
// asli) -> chip kategori -> kartu Poin (GET /points) -> daftar
// voucher. Chip filter memfilter berdasarkan layanan voucher.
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
const SERVICE_FILTERS = ["Semua", "T-Bike", "T-Car", "T-Delivere", "T-Mart", "T-Shop", "T-Food"];

export default function DashboardPromo() {
  const { lang, t } = useLanguage();
  const router = useRouter();
  const [serviceFilter, setServiceFilter] = useState("Semua");
  // Voucher yang detail S&K-nya dibuka (null = tidak ada).
  const [detailId, setDetailId] = useState(null);
  // Slide carousel banner aktif (dots mengikuti posisi gulir).
  const [slide, setSlide] = useState(0);
  const carouselRef = useRef(null);
  const slidePausedRef = useRef(false);
  // Poin ASLI dari GET /points (sama seperti Dompet): null = belum
  // dimuat/gagal — tidak pernah menampilkan angka contoh.
  const [points, setPoints] = useState(null);
  const [pointsLoading, setPointsLoading] = useState(true);
  const [pointsError, setPointsError] = useState(false);
  // Teks promo: field *_en HANYA bila bahasa aktif English,
  // fallback teks Indonesia.
  const pv = (p, field) => (lang === "en" && p[`${field}_en`] ? p[`${field}_en`] : p[field]);

  useEffect(() => {
    if (!getSession()) {
      router.replace("/dashboard/masuk");
      return;
    }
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
  }, [router]);

  // Carousel banner: geser otomatis tiap 5 detik (berhenti saat
  // disentuh/digulir manual, tab tersembunyi, atau pengguna memilih
  // gerak dikurangi). Slide = 2 voucher asli, tidak ada slide lain.
  useEffect(() => {
    if (PROMOS.length < 2) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => {
      if (slidePausedRef.current || document.hidden) return;
      setSlide((cur) => {
        const next = (cur + 1) % PROMOS.length;
        const el = carouselRef.current;
        if (el) el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
        return next;
      });
    }, 5000);
    return () => clearInterval(id);
  }, []);

  function goToSlide(i) {
    slidePausedRef.current = true;
    setSlide(i);
    const el = carouselRef.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  }

  function onCarouselScroll() {
    const el = carouselRef.current;
    if (!el || el.clientWidth === 0) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== slide && i >= 0 && i < PROMOS.length) setSlide(i);
  }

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
    "T-Food": "tfood",
  };
  function pakaiHref(voucher) {
    const q = new URLSearchParams({ promo: voucher.id });
    // Hanya bawa kelompok layanan filter bila voucher memang
    // berlaku untuk layanan itu. Yang dibawa KELOMPOK layanannya
    // (mis. T-Car), bukan varian dasarnya: di langkah pilih
    // layanan wizard semua varian kelompok itu tampil dan bisa
    // dipilih (Mobil XL, Motor Comfort, T-Delivere besar, dst.)
    // tanpa voucher terlepas. Filter "Semua" tidak membawa
    // layanan — wizard menampilkan semua layanan.
    const group = SERVICE_GROUP[serviceFilter];
    if (group && voucher.services.includes(serviceFilter)) q.set("service", group);
    return `/pesan-cepat?${q.toString()}`;
  }

  const detail = PROMOS.find((v) => v.id === detailId) || null;

  return (
    <div className="pr-page">
      <div className="pr-head">
        <Link href="/dashboard/profil" className="pr-back" aria-label={t("dash.promo.back")}>
          <ServiceIcon name="back" size={24} />
        </Link>
        <h1 className="pr-title ui-screen-title">{t("dash.promo.title")}</h1>
      </div>

      {/* 1) Banner carousel gradasi + dots — slide HANYA dari 2
          voucher asli (bannerTitle + badge/min-order ribbon +
          serviceLabel + validity; maks potongan tetap hanya di
          S&K). Ketuk slide membuka sheet S&K voucher itu. */}
      {PROMOS.length > 0 && (
        <div className="prx-carousel-wrap">
          <div
            className="prx-carousel"
            ref={carouselRef}
            onScroll={onCarouselScroll}
            onTouchStart={() => { slidePausedRef.current = true; }}
            onPointerDown={() => { slidePausedRef.current = true; }}
          >
            {PROMOS.map((v) => (
              <button
                key={v.id}
                type="button"
                className="prx-slide"
                onClick={() => setDetailId(v.id)}
                aria-label={t("dash.promo.detail.aria").replace("{title}", lang === "en" ? (v.title_en || v.title) : v.title)}
              >
                <span className="prx-slide-ribbons">
                  {pv(v, "badge") && <span className="ui-ribbon prx-ribbon">{pv(v, "badge")}</span>}
                  <span className="ui-ribbon prx-ribbon">{t("dash.promo.minOrder").replace("{amount}", rupiah(v.minOrder))}</span>
                </span>
                <span className="prx-slide-disc">{pv(v, "bannerTitle")}</span>
                <span className="prx-slide-sub">{pv(v, "serviceLabel")} · {pv(v, "validity")}</span>
              </button>
            ))}
          </div>
          {PROMOS.length > 1 && (
            <div className="prx-dots">
              {PROMOS.map((v, i) => (
                <button
                  key={v.id}
                  type="button"
                  className={`prx-dot${slide === i ? " prx-dot--on" : ""}`}
                  aria-label={t("dash.promo.carousel.dot").replace("{n}", String(i + 1))}
                  aria-current={slide === i}
                  onClick={() => goToSlide(i)}
                >
                  <span aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2) Chip filter layanan pola referensi UI (pill, aktif
          .ui-chip--on) — tampil karena ada voucher; memfilter
          kartu voucher berdasarkan layanan yang berlaku. */}
      {PROMOS.length > 0 && (
        <div className="prx-filters">
          {SERVICE_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              className={`ui-chip prx-filter${serviceFilter === s ? " ui-chip--on" : ""}`}
              aria-pressed={serviceFilter === s}
              onClick={() => setServiceFilter(s)}
            >
              {s === "Semua" ? t("dash.promo.service.all") : s}
            </button>
          ))}
        </div>
      )}

      {/* 3) Kartu Poin — saldo poin ASLI dari GET /points; tombol
          Tukar menuju bagian Tukar Poin yang sudah ada di Dompet.
          Gagal dimuat = catatan jujur, bukan angka contoh. */}
      <div className="ui-card prx-points">
        <span className="ui-tile ui-tile--yellow">
          <img src="/tinulung-poin.png" alt="" width={34} height={34} loading="lazy" decoding="async" />
        </span>
        <span className="prx-points-main">
          <span className="prx-points-title">{t("dash.promo.points.title")}</span>
          <span className="prx-points-balance">
            {pointsLoading
              ? t("dash.wallet.redeem.loading")
              : pointsError || typeof points !== "number"
                ? t("dash.wallet.redeem.error")
                : t("dash.promo.points.balance").replace("{points}", points.toLocaleString(lang === "en" ? "en-US" : "id-ID"))}
          </span>
          <span className="ui-meta prx-points-rule">{t("dash.wallet.redeem.rule")}</span>
        </span>
        <Link href="/dashboard/dompet#tukar-poin" className="btn prx-points-btn">
          {t("dash.promo.points.redeem")}
        </Link>
      </div>

      {/* 4) Daftar voucher (banner gradasi + ribbon syarat). */}
      {visiblePromos.length === 0 ? (
        <div className="ui-card ui-card--flat prx-empty">
          <span className="ui-tile ui-tile--blue"><ServiceIcon name="tag" size={22} /></span>
          <p className="prx-empty-title">{t("dash.promo.emptyFilter.title")}</p>
          <p className="ui-meta prx-empty-sub">{t("dash.promo.emptyFilter.sub")}</p>
          <button type="button" className="btn" onClick={() => setServiceFilter("Semua")}>{t("dash.promo.emptyFilter.btn")}</button>
        </div>
      ) : (
        visiblePromos.map((v) => (
          <article key={v.id} className="ui-card ui-card--flush prx-voucher" onClick={() => setDetailId(v.id)}>
            <div className="prx-voucher-banner">
              <span className="prx-slide-ribbons">
                {pv(v, "badge") && <span className="ui-ribbon prx-ribbon">{pv(v, "badge")}</span>}
                <span className="ui-ribbon prx-ribbon">{t("dash.promo.minOrder").replace("{amount}", rupiah(v.minOrder))}</span>
              </span>
              <p className="prx-voucher-disc">{pv(v, "bannerTitle")}</p>
            </div>
            <div className="prx-voucher-body">
              <div className="prx-voucher-meta">
                <p className="prx-voucher-services">{pv(v, "serviceLabel")}</p>
                <p className="ui-meta prx-voucher-validity">
                  <ServiceIcon name="calendar" size={16} />
                  {pv(v, "validity")}
                </p>
              </div>
              <span className="prx-voucher-actions">
                <button
                  type="button"
                  className="prx-terms-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDetailId(v.id);
                  }}
                >
                  {t("dash.promo.termsBtn")}
                </button>
                <Link
                  className="btn prx-pakai"
                  href={pakaiHref(v)}
                  onClick={(e) => e.stopPropagation()}
                >
                  {t("dash.promo.use")}
                </Link>
              </span>
            </div>
          </article>
        ))
      )}


      {/* Detail voucher (bottom sheet .ui-sheet + .ui-handle di atas
          overlay .qo-overlay yang sama): S&K lengkap voucher yang
          diklik + tombol "Pakai" -> /pesan-cepat. */}
      {detail && (
        <div className="qo-overlay" onClick={() => setDetailId(null)}>
          <div
            className="qo-dialog ui-sheet prx-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={t("dash.promo.detail.aria").replace("{title}", lang === "en" ? (detail.title_en || detail.title) : detail.title)}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="ui-handle" aria-hidden="true" style={{ display: "block" }} />
            <button type="button" className="qo-dialog-x" onClick={() => setDetailId(null)} aria-label={t("dash.common.close")}>✕</button>
            <div className="prx-voucher-banner prx-detail-banner">
              <span className="prx-slide-ribbons">
                {pv(detail, "badge") && <span className="ui-ribbon prx-ribbon">{pv(detail, "badge")}</span>}
                <span className="ui-ribbon prx-ribbon">{t("dash.promo.minOrder").replace("{amount}", rupiah(detail.minOrder))}</span>
              </span>
              <p className="prx-voucher-disc">{pv(detail, "bannerTitle")}</p>
            </div>
            <h2 className="ui-section-title prx-detail-title">{lang === "en" ? (detail.title_en || detail.title) : detail.title}</h2>
            <p className="prx-detail-meta">{t("dash.promo.detail.applies")}{pv(detail, "serviceLabel")}</p>
            <p className="prx-detail-meta">
              <ServiceIcon name="calendar" size={16} />
              {pv(detail, "validity")}
            </p>
            <h3 className="ui-section-title prx-detail-label">{t("dash.promo.detail.terms")}</h3>
            <ol className="prx-detail-terms">
              {(lang === "en" && detail.terms_en ? detail.terms_en : detail.terms).map((term, i) => (
                <li key={i}>{term}</li>
              ))}
            </ol>
            {/* Penjelasan kelayakan: voucher tidak berlaku untuk
                layanan filter yang sedang dipilih — jangan diam. */}
            {serviceFilter !== "Semua" && !detail.services.includes(serviceFilter) && (
              <p className="prx-detail-meta" role="note">
                {lang === "en"
                  ? `Not valid for ${serviceFilter} — valid for ${pv(detail, "serviceLabel")}.`
                  : `Tidak berlaku untuk ${serviceFilter} — berlaku untuk ${pv(detail, "serviceLabel")}.`}
              </p>
            )}
            <Link className="ui-cta" href={pakaiHref(detail)} onClick={() => setDetailId(null)}>
              <span className="ui-cta-main">
                <span className="ui-cta-label">{t("dash.promo.use")}</span>
              </span>
              <span className="ui-cta-arrow"><ServiceIcon name="chevron" size={20} /></span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
