"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession } from "../lib/dashboard";
import { PROMOS, promoAppliesToService } from "../lib/promos";
import { rupiah } from "../lib/services-public";
import {
  apiFetch, customerHeaders, statusLabel, merchantStageLabel,
  normalizeStatus, formatDateTime,
} from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";
import ServiceIcon from "./ServiceIcon";
import { tfoodPagesDict } from "../lib/i18n/tfood-pages";

// Halaman T-Food Paket C: Promo, Riwayat, Koleksi (pola GoFood,
// biru Tinulung #274BA7 -> #1B9BFF, judul rata kiri + chip kembali,
// TANPA menu bawah — itu milik koordinator). CSS: app/ui-tfood-pages.css
// (prefix tfp-, di-import tiap page.jsx; koordinator boleh memindahkannya
// ke layout.jsx).
//
// DATA ASLI, tanpa karangan:
// - Promo: 2 voucher dari app/lib/promos.js (PROMOS) + promo warung
//   dari GET /food/merchants (merchants[].promos[]). Cakupan layanan
//   voucher dicek promoAppliesToService(promo, "tfood") — saat ini
//   KEDUA voucher belum berlaku untuk T-Food (Rp5.000 hanya
//   T-Bike/T-Car; 50% pengguna baru T-Bike/T-Car/T-Delivere/T-Mart/
//   T-Shop), jadi kartu menulis jujur "Belum berlaku untuk T-Food"
//   + S&K lengkap dari promos.js. "Maks Rp7.000" hanya ada di S&K
//   voucher 50% (perintah Andrea di promos.js), tidak di banner/kartu.
// - Riwayat: GET /rides/history?page=&limit= (endpoint yang sama
//   dengan Aktivitas), disaring order T-Food di klien (food_order /
//   merchant_id / service_type "T-Food" / variant "tfood"). Foto
//   warung tidak ada di data riwayat — diambil best-effort dari
//   GET /food/merchants (hanya warung yang sedang buka); tanpa foto
//   tampil placeholder ikon.
// - Koleksi: BELUM ada tabel/API favorit merchant di repo, jadi
//   halaman ini keadaan kosong jujur (tanpa migrasi/API karangan).
//   Favorit butuh tabel baru + endpoint — keputusan koordinator/Andrea.
//
// Auth-gate pola customer (sama seperti /dashboard/promo): tanpa
// cache sesi pelanggan -> /dashboard/masuk; sesi server yang benar-
// benar habis ditangani apiFetch (401 -> /masuk).

// t() dari hook bahasa; kunci tfoodpages.* dibaca dari kamus lokal
// sebagai fallback sampai koordinator menggabungkannya ke index.js.
function useTFoodT() {
  const { lang, t } = useLanguage();
  const tt = useCallback(
    (key) => {
      const v = t(key);
      if (v !== key) return v;
      return tfoodPagesDict[lang]?.[key] ?? tfoodPagesDict.id[key] ?? key;
    },
    [lang, t],
  );
  return { lang, tt };
}

function useCustomerGate() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!getSession()) {
      router.replace("/dashboard/masuk");
      return;
    }
    setReady(true);
  }, [router]);
  return ready;
}

function TFoodHead({ title, tt }) {
  return (
    <div className="tfp-head">
      <Link href="/t-food" className="tfp-back" aria-label={tt("tfoodpages.back")}>
        <ServiceIcon name="back" size={22} />
      </Link>
      <h1 className="tfp-title">{title}</h1>
    </div>
  );
}

function EmptyState({ icon, title, sub, action }) {
  return (
    <div className="tfp-empty">
      <span className="tfp-empty-icon" aria-hidden="true">
        <ServiceIcon name={icon} size={30} />
      </span>
      <p className="tfp-empty-title">{title}</p>
      <p className="tfp-empty-sub">{sub}</p>
      {action}
    </div>
  );
}

/* ================= Promo ================= */

export function TFoodPromo() {
  const { lang, tt } = useTFoodT();
  const ready = useCustomerGate();
  // Promo warung asli: null = memuat, "error" = gagal, [] = tidak ada.
  const [merchantPromos, setMerchantPromos] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setMerchantPromos(null);
    apiFetch("/food/merchants").then((r) => {
      if (cancelled) return;
      if (!r.ok || !Array.isArray(r.data?.merchants)) {
        setMerchantPromos("error");
        return;
      }
      const list = [];
      for (const m of r.data.merchants) {
        if (!m || m.aktif === false || !Array.isArray(m.promos)) continue;
        for (const p of m.promos) {
          if (p) list.push({ merchant: m, promo: p });
        }
      }
      setMerchantPromos(list);
    });
    return () => { cancelled = true; };
  }, [ready, reloadKey]);

  // Teks voucher: field *_en hanya bila bahasa aktif English.
  const pv = (p, field) => (lang === "en" && p[`${field}_en`] ? p[`${field}_en`] : p[field]);

  return (
    <div className="tfp-page">
      <TFoodHead title={tt("tfoodpages.promo.title")} tt={tt} />

      {/* Banner gradasi biru Tinulung. */}
      <section className="tfp-banner">
        <span className="tfp-banner-icon" aria-hidden="true">
          <ServiceIcon name="percent" size={30} />
        </span>
        <span className="tfp-banner-text">
          <strong>{tt("tfoodpages.promo.bannerTitle")}</strong>
          <small>{tt("tfoodpages.promo.bannerSub")}</small>
        </span>
      </section>

      {/* Voucher Tinulung asli (PROMOS). */}
      <h2 className="tfp-section">{tt("tfoodpages.promo.voucherSection")}</h2>
      <div className="tfp-list">
        {PROMOS.map((v) => {
          const applies = promoAppliesToService(v, "tfood");
          const terms = pv(v, "terms") || [];
          return (
            <article key={v.id} className="tfp-voucher">
              <div className="tfp-voucher-top">
                <span className="tfp-voucher-icon" aria-hidden="true">
                  <ServiceIcon name="tag" size={22} />
                </span>
                <span className="tfp-voucher-main">
                  <span className="tfp-voucher-title">{pv(v, "bannerTitle")}</span>
                  <span className="tfp-voucher-sub">
                    {pv(v, "serviceLabel")} · {pv(v, "validity")}
                  </span>
                  <span className="tfp-chips">
                    {pv(v, "badge") && <span className="tfp-chip">{pv(v, "badge")}</span>}
                    <span className="tfp-chip">
                      {tt("tfoodpages.promo.minOrder").replace("{amount}", rupiah(v.minOrder))}
                    </span>
                    <span className={`tfp-chip${applies ? " tfp-chip--on" : " tfp-chip--off"}`}>
                      {tt(applies ? "tfoodpages.promo.forFood" : "tfoodpages.promo.notForFood")}
                    </span>
                  </span>
                </span>
              </div>
              {terms.length > 0 && (
                <details className="tfp-terms">
                  <summary>{tt("tfoodpages.promo.terms")}</summary>
                  <ul>
                    {terms.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </details>
              )}
              <Link href="/t-food" className="tfp-btn tfp-btn--primary">
                {tt("tfoodpages.promo.use")}
              </Link>
            </article>
          );
        })}
      </div>

      {/* Promo warung asli dari GET /food/merchants promos[]. */}
      <h2 className="tfp-section">{tt("tfoodpages.promo.merchantSection")}</h2>
      {merchantPromos === null ? (
        <p className="tfp-note" role="status">{tt("tfoodpages.loading")}</p>
      ) : merchantPromos === "error" ? (
        <EmptyState
          icon="percent"
          title={tt("tfoodpages.promo.merchantError")}
          sub=""
          action={(
            <button type="button" className="tfp-btn" onClick={() => setReloadKey((k) => k + 1)}>
              {tt("tfoodpages.retry")}
            </button>
          )}
        />
      ) : merchantPromos.length === 0 ? (
        <EmptyState
          icon="percent"
          title={tt("tfoodpages.promo.merchantEmptyTitle")}
          sub={tt("tfoodpages.promo.merchantEmptySub")}
          action={(
            <Link href="/t-food" className="tfp-btn tfp-btn--primary">
              {tt("tfoodpages.explore")}
            </Link>
          )}
        />
      ) : (
        <div className="tfp-list">
          {merchantPromos.map(({ merchant: m, promo: p }) => (
            <article key={`${m.id}-${p.id}`} className="tfp-merchant-promo">
              {m.foto_url ? (
                // Foto warung asli dari API publik.
                // eslint-disable-next-line @next/next/no-img-element
                <img className="tfp-merchant-img" src={m.foto_url} alt="" loading="lazy" />
              ) : (
                <span className="tfp-merchant-img tfp-merchant-img--empty" aria-hidden="true">
                  <ServiceIcon name="food" size={26} />
                </span>
              )}
              <span className="tfp-merchant-main">
                <span className="tfp-merchant-name">{m.nama}</span>
                <span className="tfp-merchant-label">
                  {p.nama ? `${p.nama} · ` : ""}
                  {tt("tfoodpages.promo.merchantDiscount").replace(
                    "{percent}",
                    String(p.persen_diskon ?? ""),
                  )}
                </span>
                <span className="tfp-chips">
                  {p.min_belanja > 0 && (
                    <span className="tfp-chip">
                      {tt("tfoodpages.promo.merchantMinSpend").replace("{amount}", rupiah(p.min_belanja))}
                    </span>
                  )}
                  {p.maks_diskon != null && p.maks_diskon > 0 && (
                    <span className="tfp-chip">
                      {tt("tfoodpages.promo.merchantMaxDiscount").replace("{amount}", rupiah(p.maks_diskon))}
                    </span>
                  )}
                </span>
              </span>
              <Link href={`/t-food/${m.id}`} className="tfp-btn tfp-btn--small">
                {tt("tfoodpages.promo.viewMerchant")}
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/* ================= Riwayat ================= */

const HISTORY_PAGE_SIZE = 20;

function isFoodOrder(o) {
  if (!o) return false;
  return Boolean(
    o.food_order ||
    o.merchant_id != null ||
    o.service_type === "T-Food" ||
    o.variant === "tfood",
  );
}

function itemSummary(order, tt) {
  const items = Array.isArray(order.food_order?.items) ? order.food_order.items : [];
  const parts = items
    .filter((it) => it && it.nama)
    .map((it) => `${it.qty != null && it.qty > 0 ? `${it.qty}× ` : ""}${it.nama}`);
  if (parts.length === 0) return "";
  if (parts.length <= 2) return parts.join(", ");
  return `${parts.slice(0, 2).join(", ")} ${tt("tfoodpages.history.moreItems").replace("{n}", String(parts.length - 2))}`;
}

export function TFoodHistory() {
  const { lang, tt } = useTFoodT();
  const ready = useCustomerGate();
  const [orders, setOrders] = useState([]);
  const [page, setPage] = useState(0); // halaman terakhir yang dimuat
  const [totalPages, setTotalPages] = useState(null);
  const [state, setState] = useState("loading"); // loading | ready | error
  const [loadingMore, setLoadingMore] = useState(false);
  const [photos, setPhotos] = useState({}); // merchant_id -> foto_url
  const busyRef = useRef(false);

  // Foto warung best-effort dari daftar merchant publik (yang sedang
  // buka saja); gagal = placeholder, bukan penghalang riwayat.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    apiFetch("/food/merchants").then((r) => {
      if (cancelled || !r.ok || !Array.isArray(r.data?.merchants)) return;
      const map = {};
      for (const m of r.data.merchants) {
        if (m?.id != null && m.foto_url) map[m.id] = m.foto_url;
      }
      setPhotos(map);
    });
    return () => { cancelled = true; };
  }, [ready]);

  // Muat halaman berikutnya; muatan awal menelusuri sampai 3 halaman
  // (atau 10 order T-Food) supaya saringan klien tidak menampilkan
  // kosong padahal order makanan ada di halaman berikutnya.
  const loadNext = useCallback(async (fromPage, collected) => {
    if (busyRef.current) return;
    busyRef.current = true;
    let nextPage = fromPage;
    let acc = collected;
    let pages = totalPages;
    let ok = true;
    const maxPagesThisRun = fromPage === 0 ? 3 : 1;
    for (let i = 0; i < maxPagesThisRun; i += 1) {
      if (pages != null && nextPage >= pages) break;
      if (fromPage === 0 && acc.length >= 10) break;
      const r = await apiFetch(
        `/rides/history?page=${nextPage + 1}&limit=${HISTORY_PAGE_SIZE}`,
        { headers: customerHeaders() },
      );
      if (!r.ok) { ok = false; break; }
      const raw = Array.isArray(r.data) ? r.data : r.data?.rides || r.data?.orders || [];
      nextPage += 1;
      pages = r.data?.pagination?.total_pages ?? nextPage;
      acc = [...acc, ...raw.filter(isFoodOrder)];
      if (raw.length === 0) break;
    }
    busyRef.current = false;
    setLoadingMore(false);
    if (!ok && acc.length === 0 && fromPage === 0) {
      setState("error");
      return;
    }
    setOrders(acc);
    setPage(nextPage);
    setTotalPages(pages);
    setState("ready");
  }, [totalPages]);

  useEffect(() => {
    if (!ready) return;
    setState("loading");
    setOrders([]);
    setPage(0);
    setTotalPages(null);
    loadNext(0, []);
    // loadNext sengaja hanya untuk muatan awal saat gate siap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const exhausted = totalPages != null && page >= totalPages;

  return (
    <div className="tfp-page">
      <TFoodHead title={tt("tfoodpages.history.title")} tt={tt} />

      {state === "loading" ? (
        <p className="tfp-note" role="status">{tt("tfoodpages.loading")}</p>
      ) : state === "error" ? (
        <EmptyState
          icon="history"
          title={tt("tfoodpages.history.error")}
          sub=""
          action={(
            <button
              type="button"
              className="tfp-btn"
              onClick={() => { setState("loading"); loadNext(0, []); }}
            >
              {tt("tfoodpages.retry")}
            </button>
          )}
        />
      ) : orders.length === 0 ? (
        <EmptyState
          icon="receipt"
          title={tt(exhausted ? "tfoodpages.history.emptyTitle" : "tfoodpages.history.noneYetTitle")}
          sub={tt(exhausted ? "tfoodpages.history.emptySub" : "tfoodpages.history.noneYetSub")}
          action={exhausted ? (
            <Link href="/t-food" className="tfp-btn tfp-btn--primary">
              {tt("tfoodpages.explore")}
            </Link>
          ) : null}
        />
      ) : (
        <div className="tfp-list">
          {orders.map((o) => {
            const merchantId = o.merchant_id ?? null;
            const photo = merchantId != null ? photos[merchantId] : null;
            const stage = normalizeStatus(o.status) === "SEARCHING"
              ? merchantStageLabel(o, lang)
              : null;
            const summary = itemSummary(o, tt);
            return (
              <article key={o.id} className="tfp-order">
                <div className="tfp-order-top">
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="tfp-order-img" src={photo} alt="" loading="lazy" />
                  ) : (
                    <span className="tfp-order-img tfp-order-img--empty" aria-hidden="true">
                      <ServiceIcon name="food" size={24} />
                    </span>
                  )}
                  <span className="tfp-order-main">
                    <span className="tfp-order-name">
                      {o.food_order?.merchant_nama || tt("tfoodpages.history.merchantFallback")}
                    </span>
                    <span className="tfp-order-meta">
                      {formatDateTime(o.created_at, lang)} · {stage || statusLabel(o.status, lang)}
                    </span>
                    {summary && <span className="tfp-order-items">{summary}</span>}
                  </span>
                </div>
                <div className="tfp-order-foot">
                  <span className="tfp-order-total">
                    <small>{tt("tfoodpages.history.total")}</small>
                    <strong>{o.total_fare != null ? rupiah(o.total_fare) : "—"}</strong>
                  </span>
                  <Link
                    href={merchantId != null ? `/t-food/${merchantId}` : "/t-food"}
                    className="tfp-btn tfp-btn--small tfp-btn--primary"
                  >
                    {tt("tfoodpages.history.reorder")}
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {state === "ready" && !exhausted && (
        <button
          type="button"
          className="tfp-btn tfp-load-more"
          disabled={loadingMore}
          onClick={() => { setLoadingMore(true); loadNext(page, orders); }}
        >
          {tt(loadingMore ? "tfoodpages.history.loadingMore" : "tfoodpages.history.loadMore")}
        </button>
      )}
    </div>
  );
}

/* ================= Koleksi ================= */

// Ilustrasi SVG sederhana: mangkuk + penanda favorit (tanpa emoji,
// tanpa aset aplikasi lain).
function CollectionIllustration() {
  return (
    <svg className="tfp-illustration" viewBox="0 0 160 120" role="img" aria-hidden="true">
      <circle cx="80" cy="58" r="46" className="tfp-illu-bg" />
      <path d="M38 62h84a42 42 0 0 1-84 0Z" className="tfp-illu-bowl" />
      <path d="M58 96h44" className="tfp-illu-line" />
      <path d="M62 48c0-6 6-6 6-12M80 48c0-6 6-6 6-12M98 48c0-6 6-6 6-12" className="tfp-illu-steam" />
      <path d="M118 22v26l-8-6-8 6V22a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3Z" className="tfp-illu-bookmark" />
    </svg>
  );
}

export function TFoodCollection() {
  const { tt } = useTFoodT();
  useCustomerGate();
  // Belum ada tabel/API favorit merchant — keadaan kosong jujur.
  // Jangan tampilkan warung contoh seolah-olah koleksi pelanggan.
  return (
    <div className="tfp-page">
      <TFoodHead title={tt("tfoodpages.collection.title")} tt={tt} />
      <div className="tfp-empty tfp-empty--collection">
        <CollectionIllustration />
        <p className="tfp-empty-title">{tt("tfoodpages.collection.emptyTitle")}</p>
        <p className="tfp-empty-sub">{tt("tfoodpages.collection.emptySub")}</p>
        <Link href="/t-food" className="tfp-btn tfp-btn--primary">
          {tt("tfoodpages.explore")}
        </Link>
      </div>
    </div>
  );
}
