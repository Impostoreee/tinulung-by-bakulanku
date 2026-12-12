"use client";
// Beranda T-Food (/t-food) + Warung Terdekat (/t-food/terdekat)
// — Paket A, 11 Des 2026. Pola layar mengikuti pratinjau T-Food
// (header gradasi biru Tinulung #274BA7 -> #1B9BFF, pill alamat
// antar, banner promo carousel + dots, pill pencarian tumpang
// tindih, 4 ubin, "Pilihan untukmu" horizontal, kategori bundar
// 2 baris, daftar warung + chip saring), TANPA menu bawah (chrome
// /t-food disembunyikan AppShell oleh koordinator), judul rata
// kiri, ikon SVG, target sentuh >= 44px, tema terang+malam lewat
// variabel tema yang ada (app/ui-tfood.css).
//
// Data ASLI saja: warung GET /food/merchants (publik hanya
// APPROVED + aktif + sedang buka), voucher PROMOS
// (app/lib/promos.js) dengan label cakupan jujur — kedua voucher
// saat ini TIDAK berlaku untuk T-Food (promoAppliesToService),
// jadi banner menyebut layanan yang berlaku + "Tidak berlaku
// untuk T-Food", bukan mengklaim bisa dipakai di sini. Angka
// maksimum potongan voucher 50% tidak pernah ditampilkan di
// banner (aturan di promos.js). Keadaan 0 warung = kosong jujur,
// tanpa warung contoh/karangan.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import ServiceIcon from "./ServiceIcon";
import {
  TFoodCategoryIcon,
  TFoodLocationSheet,
  useTFoodAuthGate,
  useTFoodDestination,
  useTfoodT,
} from "./TFoodShared";
import {
  TFoodCard,
  TFoodCardHorizontal,
  TFoodChips,
  TFoodListState,
} from "./TFoodCard";
import { PROMOS, promoAppliesToService } from "../lib/promos";
import {
  TFOOD_CATEGORIES,
  enrichMerchants,
  fetchTFoodMerchants,
  filterMerchants,
  formatRupiah,
  sortMerchants,
} from "../lib/tfood-client";

const CATEGORY_TONES = ["peach", "yellow", "pink", "sky", "violet", "teal", "blue", "green"];

function useMerchants(enabled) {
  const [state, setState] = useState({ status: "loading", merchants: [] });
  const load = useCallback(async () => {
    setState((prev) => ({ status: "loading", merchants: prev.merchants }));
    const result = await fetchTFoodMerchants();
    setState(result);
  }, []);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  return { ...state, reload: load };
}

function SessionState({ status }) {
  const { tt } = useTfoodT();
  if (status === "unknown") {
    return (
      <div className="tf-page">
        <div className="tf-state tf-state--page">
          <span className="tf-state-icon"><ServiceIcon name="food" size={30} /></span>
          <h1 className="tf-state-title">{tt("tfood.sessionErrorTitle")}</h1>
          <p className="tf-state-desc">{tt("tfood.sessionErrorDesc")}</p>
          <button
            type="button"
            className="tf-state-btn"
            onClick={() => window.location.reload()}
          >
            {tt("tfood.retry")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="tf-page">
      <div className="tf-state tf-state--page" aria-busy="true">
        <p className="tf-state-desc" role="status">{tt("tfood.loading")}</p>
      </div>
    </div>
  );
}

function LocationPill({ destination, onOpen }) {
  const { tt } = useTfoodT();
  return (
    <button
      type="button"
      className="tf-location-pill"
      onClick={onOpen}
      aria-label={tt("tfood.chooseLocation")}
    >
      <ServiceIcon name="pin" size={19} />
      <span className="tf-location-main">
        <small>{tt("tfood.deliverTo")}</small>
        <strong>{destination?.label || tt("tfood.locationNotSet")}</strong>
      </span>
      <ServiceIcon name="chevron" size={17} className="tf-icon-down" />
    </button>
  );
}

function SearchPill({ query, onChange }) {
  const { tt } = useTfoodT();
  return (
    <div className="tf-search">
      <ServiceIcon name="search" size={20} />
      <input
        type="search"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        placeholder={tt("tfood.searchPlaceholder")}
        aria-label={tt("tfood.searchLabel")}
        autoComplete="off"
      />
      {query && (
        <button
          type="button"
          className="tf-search-clear"
          onClick={() => onChange("")}
          aria-label={tt("tfood.clearSearch")}
        >
          <ServiceIcon name="plus" size={18} className="tf-icon-close" />
        </button>
      )}
    </div>
  );
}

// Banner voucher asli (PROMOS) carousel geser + dots. Label
// cakupan jujur per promoAppliesToService(promo, "tfood").
function PromoCarousel() {
  const { lang, tt } = useTfoodT();
  const [index, setIndex] = useState(0);
  const trackRef = useRef(null);

  function handleScroll() {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    setIndex(Math.max(0, Math.min(PROMOS.length - 1, next)));
  }

  function goTo(next) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
    setIndex(next);
  }

  return (
    <section className="tf-promo" aria-label={tt("tfood.tilePromo")}>
      <div className="tf-promo-track" ref={trackRef} onScroll={handleScroll}>
        {PROMOS.map((promo, i) => {
          const forFood = promoAppliesToService(promo, "tfood");
          const title = lang === "en" ? promo.title_en || promo.title : promo.title;
          const badge = lang === "en" ? promo.badge_en || promo.badge : promo.badge;
          const serviceLabel =
            lang === "en" ? promo.serviceLabel_en || promo.serviceLabel : promo.serviceLabel;
          const validity =
            lang === "en" ? promo.validity_en || promo.validity : promo.validity;
          return (
            <Link
              key={promo.id}
              href="/t-food/promo"
              className={`tf-promo-banner${i % 2 ? " tf-promo-banner--alt" : ""}`}
              aria-label={tt("tfood.voucherAria")}
            >
              <span className="tf-promo-icon"><ServiceIcon name="percent" size={26} /></span>
              <span className="tf-promo-main">
                <span className="tf-promo-title-row">
                  <strong>{title}</strong>
                  {badge && <span className="tf-promo-badge">{badge}</span>}
                </span>
                <small>
                  {tt("tfood.voucherMin", { price: formatRupiah(promo.minOrder) })}
                  {" · "}
                  {serviceLabel}
                </small>
                <small className="tf-promo-scope">
                  {forFood ? tt("tfood.voucherForFood") : tt("tfood.voucherNotFood")}
                  {" · "}
                  {validity}
                </small>
              </span>
              <ServiceIcon name="chevron" size={20} />
            </Link>
          );
        })}
      </div>
      <div className="tf-promo-dots">
        {PROMOS.map((promo, i) => (
          <button
            key={promo.id}
            type="button"
            className={`tf-promo-dot${index === i ? " tf-promo-dot--on" : ""}`}
            aria-label={`${tt("tfood.tilePromo")} ${i + 1}`}
            aria-current={index === i || undefined}
            onClick={() => goTo(i)}
          />
        ))}
      </div>
    </section>
  );
}

function emptyKind({ status, rawCount, filteredCount, chip, destination }) {
  if (status === "loading") return "loading";
  if (status === "error") return "error";
  if (rawCount === 0) return "empty";
  if (filteredCount === 0) {
    return chip === "under5k" && !destination ? "under5k-location" : "no-match";
  }
  return null;
}

export default function TFoodHome() {
  const { tt } = useTfoodT();
  const auth = useTFoodAuthGate();
  const { destination, sheetOpen, openSheet, closeSheet, chooseDestination } =
    useTFoodDestination();
  // Merchants publik diambil paralel dengan pemeriksaan sesi
  // (performa 12 Des 2026) — tampilan tetap menunggu auth.
  const { status, merchants, reload } = useMerchants(true);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(null);
  const [chip, setChip] = useState("all");
  const [sort, setSort] = useState("default");
  const listRef = useRef(null);

  const enriched = useMemo(
    () => enrichMerchants(merchants, destination),
    [merchants, destination],
  );
  const filtered = useMemo(
    () => filterMerchants(enriched, { query, category, chip, sort }),
    [enriched, query, category, chip, sort],
  );
  const forYou = useMemo(() => sortMerchants(enriched, "default").slice(0, 8), [enriched]);
  const searching = query.trim().length > 0;
  const stateKind = emptyKind({
    status,
    rawCount: merchants.length,
    filteredCount: filtered.length,
    chip,
    destination,
  });

  const scrollToList = useCallback(() => {
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  function handleChip(next) {
    setChip(next);
    setSort(next === "nearest" ? "nearest" : "default");
  }

  function handleCheapTile() {
    setChip("all");
    setSort("cheap");
    scrollToList();
  }

  function handleCategory(id) {
    setCategory((prev) => (prev === id ? null : id));
    scrollToList();
  }

  function resetFilters() {
    setQuery("");
    setCategory(null);
    setChip("all");
    setSort("default");
  }

  if (auth !== "signed-in") return <SessionState status={auth} />;

  const listTitle = searching
    ? tt("tfood.resultTitle")
    : category
      ? tt("tfood.categoryTitle", { name: tt(`tfood.cat.${category}`) })
      : tt("tfood.listTitle");

  return (
    <div className="tf-page">
      <header className="tf-header">
        <div className="tf-header-row">
          <Link href="/beranda" className="tf-round-btn" aria-label={tt("tfood.backHome")}>
            <ServiceIcon name="back" size={22} />
          </Link>
          <LocationPill destination={destination} onOpen={openSheet} />
          <Link href="/t-food/koleksi" className="tf-header-action">
            <span className="tf-round-btn"><ServiceIcon name="bookmark" size={20} /></span>
            <small>{tt("tfood.collections")}</small>
          </Link>
          <Link href="/t-food/riwayat" className="tf-header-action">
            <span className="tf-round-btn"><ServiceIcon name="history" size={20} /></span>
            <small>{tt("tfood.history")}</small>
          </Link>
        </div>
        <h1 className="tf-header-title">{tt("tfood.title")}</h1>
        <p className="tf-header-tagline">{tt("tfood.tagline")}</p>
      </header>

      <div className="tf-search-wrap">
        <SearchPill query={query} onChange={setQuery} />
      </div>

      {!searching && (
        <>
          <PromoCarousel />

          <nav className="tf-tiles" aria-label={tt("tfood.title")}>
            <Link href="/t-food/terdekat" className="tf-tile">
              <span className="tf-tile-icon tf-tone--blue"><ServiceIcon name="pin" size={25} /></span>
              <span>{tt("tfood.tileNearest")}</span>
            </Link>
            <button type="button" className="tf-tile" onClick={handleCheapTile}>
              <span className="tf-tile-icon tf-tone--teal"><ServiceIcon name="motor" size={25} /></span>
              <span>{tt("tfood.tileCheap")}</span>
            </button>
            <Link href="/t-food/promo" className="tf-tile">
              <span className="tf-tile-icon tf-tone--yellow"><ServiceIcon name="percent" size={25} /></span>
              <span>{tt("tfood.tilePromo")}</span>
            </Link>
            <Link href="/t-food/riwayat" className="tf-tile">
              <span className="tf-tile-icon tf-tone--violet"><ServiceIcon name="history" size={25} /></span>
              <span>{tt("tfood.tileHistory")}</span>
            </Link>
          </nav>

          <section className="tf-section" aria-label={tt("tfood.forYou")}>
            <div className="tf-section-head">
              <h2 className="tf-section-title">{tt("tfood.forYou")}</h2>
              <button type="button" className="tf-section-link" onClick={scrollToList}>
                {tt("tfood.seeAll")}
              </button>
            </div>
            {status === "ok" && forYou.length > 0 ? (
              <div className="tf-foryou-track">
                {forYou.map((merchant) => (
                  <TFoodCardHorizontal key={merchant.id} merchant={merchant} />
                ))}
              </div>
            ) : (
              <p className="tf-section-empty">
                {status === "loading" ? tt("tfood.loading") : tt("tfood.emptyForYou")}
              </p>
            )}
          </section>

          <section className="tf-section" aria-label={tt("tfood.tasteTitle")}>
            <h2 className="tf-section-title">{tt("tfood.tasteTitle")}</h2>
            <div className="tf-categories">
              {TFOOD_CATEGORIES.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  className={`tf-category${category === item.id ? " tf-category--on" : ""}`}
                  aria-pressed={category === item.id}
                  onClick={() => handleCategory(item.id)}
                >
                  <span className={`tf-category-circle tf-tone--${CATEGORY_TONES[i % CATEGORY_TONES.length]}`}>
                    <TFoodCategoryIcon id={item.id} size={27} />
                  </span>
                  <span>{tt(`tfood.cat.${item.id}`)}</span>
                </button>
              ))}
            </div>
          </section>
        </>
      )}

      <section className="tf-section tf-list-section" ref={listRef} aria-label={listTitle}>
        <div className="tf-section-head">
          <h2 className="tf-section-title">{listTitle}</h2>
          {status === "ok" && filtered.length > 0 && (
            <span className="tf-list-count">{tt("tfood.count", { n: filtered.length })}</span>
          )}
        </div>
        <TFoodChips chip={chip} onChange={handleChip} />
        {status === "ok" && filtered.length > 0 && (sort === "cheap" || chip === "nearest") && (
          <p className="tf-list-note">
            {sort === "cheap" ? tt("tfood.sortCheap") : tt("tfood.sortNearest")}
          </p>
        )}
        {stateKind ? (
          <TFoodListState
            kind={stateKind}
            onRetry={reload}
            onReset={resetFilters}
            onSetLocation={openSheet}
          />
        ) : (
          <div className="tf-list">
            {filtered.map((merchant) => (
              <TFoodCard key={merchant.id} merchant={merchant} query={query} />
            ))}
          </div>
        )}
        {destination && status === "ok" && filtered.length > 0 && (
          <p className="tf-list-note">{tt("tfood.distanceNote")}</p>
        )}
      </section>

      <TFoodLocationSheet
        open={sheetOpen}
        current={destination}
        onClose={closeSheet}
        onSelect={chooseDestination}
      />
    </div>
  );
}

// /t-food/terdekat — judul rata kiri + pill alamat + pencarian +
// chip saring yang sama + daftar kartu yang sama, urut jarak
// estimasi bila lokasi antar ada.
export function TFoodNearest() {
  const { tt } = useTfoodT();
  const auth = useTFoodAuthGate();
  const { destination, sheetOpen, openSheet, closeSheet, chooseDestination } =
    useTFoodDestination();
  // Merchants publik diambil paralel dengan pemeriksaan sesi
  // (performa 12 Des 2026) — tampilan tetap menunggu auth.
  const { status, merchants, reload } = useMerchants(true);
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState("nearest");

  const enriched = useMemo(
    () => enrichMerchants(merchants, destination),
    [merchants, destination],
  );
  const filtered = useMemo(
    () => filterMerchants(enriched, { query, chip, sort: "nearest" }),
    [enriched, query, chip],
  );
  const stateKind = emptyKind({
    status,
    rawCount: merchants.length,
    filteredCount: filtered.length,
    chip,
    destination,
  });

  if (auth !== "signed-in") return <SessionState status={auth} />;

  return (
    <div className="tf-page">
      <header className="tf-header tf-header--sub">
        <div className="tf-header-row">
          <Link href="/t-food" className="tf-round-btn" aria-label={tt("tfood.backFood")}>
            <ServiceIcon name="back" size={22} />
          </Link>
          <LocationPill destination={destination} onOpen={openSheet} />
        </div>
        <h1 className="tf-header-title">{tt("tfood.nearestTitle")}</h1>
        <p className="tf-header-tagline">{tt("tfood.nearestDesc")}</p>
      </header>

      <div className="tf-search-wrap">
        <SearchPill query={query} onChange={setQuery} />
      </div>

      {!destination && (
        <div className="tf-location-banner">
          <span className="tf-location-banner-icon"><ServiceIcon name="pin" size={22} /></span>
          <p>{tt("tfood.nearestNeedLocation")}</p>
          <button type="button" className="tf-state-btn" onClick={openSheet}>
            {tt("tfood.setLocation")}
          </button>
        </div>
      )}

      <section className="tf-section tf-list-section" aria-label={tt("tfood.nearestTitle")}>
        <div className="tf-section-head">
          <h2 className="tf-section-title">{tt("tfood.listTitle")}</h2>
          {status === "ok" && filtered.length > 0 && (
            <span className="tf-list-count">{tt("tfood.count", { n: filtered.length })}</span>
          )}
        </div>
        <TFoodChips chip={chip} onChange={setChip} />
        {stateKind ? (
          <TFoodListState
            kind={stateKind}
            onRetry={reload}
            onReset={() => {
              setQuery("");
              setChip("nearest");
            }}
            onSetLocation={openSheet}
          />
        ) : (
          <div className="tf-list">
            {filtered.map((merchant) => (
              <TFoodCard key={merchant.id} merchant={merchant} query={query} />
            ))}
          </div>
        )}
        {destination && status === "ok" && filtered.length > 0 && (
          <p className="tf-list-note">{tt("tfood.distanceNote")}</p>
        )}
      </section>

      <TFoodLocationSheet
        open={sheetOpen}
        current={destination}
        onClose={closeSheet}
        onSelect={chooseDestination}
      />
    </div>
  );
}
