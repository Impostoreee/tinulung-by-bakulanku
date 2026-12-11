"use client";
// Beranda T-Delivere (Paket A, 11 Des 2026) — tampilan mengikuti
// pratinjau artifact pratinjau-t-delivere: banner carousel + dots
// di gradasi biru Tinulung #274BA7 -> #1B9BFF dengan tombol
// kembali bundar, kartu ambil/tujuan tumpang tindih + tombol
// tukar, alamat terakhir + favorit, bar "Minta lokasi dari
// temanmu" (label Baru), kartu voucher, lalu "T-Delivere siap
// bantuin kamu" + kartu gulir horizontal. TANPA menu bawah,
// judul rata kiri, ikon SVG inline (ServiceIcon), target sentuh
// >= 44px, kolom maks 560px, tema terang+malam lewat variabel
// tema yang ada (app/ui-tdelivere.css, prefix kelas tdv-).
//
// Data ASLI saja, semua dari props koordinator — komponen ini
// tidak mengambil data sendiri dan tidak mengarang alamat,
// voucher, atau angka apa pun:
//   lang: "id" | "en"
//   pickup / destination: { address, lat, lng } | null
//   recentPlaces / savedPlaces: [{ id?, label?, name?, address,
//     lat, lng }] (name diterima karena bentuk alamat tersimpan
//     server memakai name; label didahulukan bila ada)
//   vouchers: array PROMOS (app/lib/promos.js). Cakupan jujur
//     per promoAppliesToService(promo, "dmotor"): saat ini
//     voucher Rp5.000 hanya T-Bike/T-Car sehingga berlabel
//     "Tidak berlaku untuk T-Delivere", sedangkan voucher 50%
//     pengguna baru MEMANG termasuk T-Delivere di daftar
//     services-nya sehingga berlabel berlaku. Angka maksimum
//     potongan voucher 50% tidak pernah ditampilkan (aturan di
//     promos.js; terms tidak dirender di sini).
//   onBack(), onPickPickup(), onPickDestination(), onSwap(),
//   onPickPlace(place), onFriendLocation()
// Tempat tanpa koordinat valid tidak ditampilkan (tidak bisa
// dipakai memesan); bagian alamat yang kosong tidak dirender,
// dan bila keduanya kosong tampil satu catatan kosong jujur.
import { useRef, useState } from "react";
import ServiceIcon from "./ServiceIcon";
import { promoAppliesToService } from "../lib/promos";
import { tdelivereHomeDict } from "../lib/i18n/tdelivere-home";

function makeT(lang) {
  return (key, vars) => {
    let text =
      tdelivereHomeDict[lang]?.[key] ?? tdelivereHomeDict.id[key] ?? key;
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.replaceAll(`{${name}}`, String(value));
      }
    }
    return text;
  };
}

function formatRupiah(value) {
  return `Rp${Math.round(Number(value) || 0).toLocaleString("id-ID")}`;
}

// Normalisasi tempat dari props; null bila alamat/koordinat tidak
// layak pakai. label = nama tempat (label/name), address = alamat.
function normalizePlace(place) {
  if (!place) return null;
  const lat = Number(place.lat);
  const lng = Number(place.lng);
  const address = String(place.address || place.label || place.name || "").trim();
  if (!address || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    id: place.id ?? null,
    label: String(place.label || place.name || "").trim() || null,
    address,
    lat,
    lng,
    mine: Boolean(place.mine),
    accuracy: Number.isFinite(Number(place.accuracy)) ? Number(place.accuracy) : null,
  };
}

function normalizePlaces(places) {
  return (Array.isArray(places) ? places : []).map(normalizePlace).filter(Boolean);
}

// Ilustrasi banner: paket + motor, SVG garis putih di atas gradasi
// biru (bukan emoji, bukan aset merek lain).
function BannerArt() {
  return (
    <svg
      className="tdv-banner-art"
      viewBox="0 0 120 84"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M14 30h34M8 42h28M18 54h22" strokeOpacity=".55" />
      <path d="M62 18l20-9 20 9v22l-20 9-20-9Z" />
      <path d="M62 18l20 9 20-9M82 27v22" />
      <circle cx="52" cy="68" r="9" />
      <circle cx="102" cy="68" r="9" />
      <path d="M61 68h32M74 68l8-19h9M66 49h13" />
    </svg>
  );
}

// Banner carousel voucher asli + dots. Tanpa voucher, satu banner
// judul T-Delivere saja (tanpa klaim promo).
function BannerCarousel({ lang, vouchers, onBack, tt }) {
  const [index, setIndex] = useState(0);
  const trackRef = useRef(null);
  const slides = vouchers.length > 0 ? vouchers : [null];

  function handleScroll() {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    setIndex(Math.max(0, Math.min(slides.length - 1, next)));
  }

  function goTo(next) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
    setIndex(next);
  }

  return (
    <header className="tdv-banner">
      <button
        type="button"
        className="tdv-round-btn tdv-banner-back"
        onClick={onBack}
        aria-label={tt("tdelivere.back")}
      >
        <ServiceIcon name="back" size={22} />
      </button>
      <div
        className="tdv-banner-track"
        ref={trackRef}
        onScroll={handleScroll}
        aria-label={tt("tdelivere.bannerAria")}
      >
        {slides.map((promo, i) => {
          if (!promo) {
            return (
              <div key="plain" className="tdv-banner-slide">
                <div className="tdv-banner-main">
                  <h1 className="tdv-banner-title">{tt("tdelivere.title")}</h1>
                  <p className="tdv-banner-sub">{tt("tdelivere.tagline")}</p>
                </div>
                <BannerArt />
              </div>
            );
          }
          const forDelivere = promoAppliesToService(promo, "dmotor");
          const title =
            lang === "en" ? promo.bannerTitle_en || promo.title_en || promo.title : promo.bannerTitle || promo.title;
          const badge = lang === "en" ? promo.badge_en || promo.badge : promo.badge;
          const serviceLabel =
            lang === "en" ? promo.serviceLabel_en || promo.serviceLabel : promo.serviceLabel;
          const validity =
            lang === "en" ? promo.validity_en || promo.validity : promo.validity;
          return (
            <div
              key={promo.id || i}
              className={`tdv-banner-slide${i % 2 ? " tdv-banner-slide--alt" : ""}`}
            >
              <div className="tdv-banner-main">
                <h1 className="tdv-banner-title">{title}</h1>
                {badge && <span className="tdv-banner-badge">{badge}</span>}
                <p className="tdv-banner-sub">
                  {tt("tdelivere.voucherMin", { price: formatRupiah(promo.minOrder) })}
                  {serviceLabel ? ` · ${serviceLabel}` : ""}
                </p>
                <p className="tdv-banner-scope">
                  {forDelivere
                    ? tt("tdelivere.voucherForDelivere")
                    : tt("tdelivere.voucherNotDelivere")}
                  {validity ? ` · ${validity}` : ""}
                </p>
              </div>
              <BannerArt />
            </div>
          );
        })}
      </div>
      {slides.length > 1 && (
        <div className="tdv-banner-dots">
          {slides.map((promo, i) => (
            <button
              key={promo?.id || i}
              type="button"
              className={`tdv-banner-dot${index === i ? " tdv-banner-dot--on" : ""}`}
              aria-label={tt("tdelivere.bannerItem", { n: i + 1 })}
              aria-current={index === i || undefined}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
      )}
    </header>
  );
}

function PlaceRow({ place, icon, onPickPlace }) {
  const title = place.label || place.address;
  return (
    <li>
      <button type="button" className="tdv-place-row" onClick={() => onPickPlace(place)}>
        <span className="tdv-place-icon">
          <ServiceIcon name={icon} size={19} />
        </span>
        <span className="tdv-place-main">
          <strong>{title}</strong>
          {place.label && place.address !== title && <small>{place.address}</small>}
        </span>
        <ServiceIcon name="chevron" size={18} />
      </button>
    </li>
  );
}

const HELP_CARDS = [
  { icon: "box", titleKey: "tdelivere.helpSizeTitle", descKey: "tdelivere.helpSizeDesc" },
  { icon: "clock", titleKey: "tdelivere.helpTimeTitle", descKey: "tdelivere.helpTimeDesc" },
  { icon: "chat", titleKey: "tdelivere.helpChatTitle", descKey: "tdelivere.helpChatDesc" },
];

export default function TDelivereHome({
  lang = "id",
  pickup = null,
  destination = null,
  recentPlaces = [],
  savedPlaces = [],
  onBack,
  pickupLocating = false,
  onPickPickup,
  onPickDestination,
  onSwap,
  onPickPlace,
  onFriendLocation,
  vouchers = [],
}) {
  const tt = makeT(lang);
  const pickupPlace = normalizePlace(pickup);
  const destinationPlace = normalizePlace(destination);
  const recent = normalizePlaces(recentPlaces).slice(0, 3);
  const favorites = normalizePlaces(savedPlaces).slice(0, 3);
  // Hanya voucher yang berlaku untuk T-Delivere yang dipromosikan
  // di halaman ini (Rp5.000 T-Bike/T-Car tidak tampil).
  const voucherList = (Array.isArray(vouchers) ? vouchers : []).filter(
    (v) => v && promoAppliesToService(v, "dmotor"),
  );
  const canSwap = Boolean(pickupPlace && destinationPlace);

  return (
    <div className="tdv-page">
      <BannerCarousel lang={lang} vouchers={voucherList} onBack={onBack} tt={tt} />

      <section className="tdv-route-card" aria-label={tt("tdelivere.title")}>
        <div className="tdv-route-rows">
          <button type="button" className="tdv-route-row" onClick={onPickPickup}>
            <span className="tdv-route-dot tdv-route-dot--pickup" aria-hidden="true" />
            <span className="tdv-route-main">
              <small>{tt("tdelivere.pickupLabel")}</small>
              <strong className={pickupPlace ? undefined : "tdv-route-placeholder"}>
                {pickupPlace
                  ? pickupPlace.mine
                    ? tt("tdelivere.myLocation") +
                      (pickupPlace.accuracy != null && pickupPlace.accuracy > 100
                        ? ` · ${tt("tdelivere.distanceM", { n: Math.round(pickupPlace.accuracy) })}`
                        : "")
                    : pickupPlace.label || pickupPlace.address
                  : pickupLocating
                    ? tt("tdelivere.locating")
                    : tt("tdelivere.pickupPlaceholder")}
              </strong>
              {pickupPlace?.mine && pickupPlace.address && (
                <span className="tdv-loc-sub">{pickupPlace.address}</span>
              )}
            </span>
          </button>
          <span className="tdv-route-line" aria-hidden="true" />
          <button type="button" className="tdv-route-row" onClick={onPickDestination}>
            <span className="tdv-route-pin" aria-hidden="true">
              <ServiceIcon name="pin" size={20} />
            </span>
            <span className="tdv-route-main">
              <small>{tt("tdelivere.destinationLabel")}</small>
              <strong className={destinationPlace ? undefined : "tdv-route-placeholder"}>
                {destinationPlace
                  ? destinationPlace.label || destinationPlace.address
                  : tt("tdelivere.destinationPlaceholder")}
              </strong>
            </span>
            <ServiceIcon name="search" size={19} />
          </button>
        </div>
        <button
          type="button"
          className="tdv-swap-btn"
          onClick={onSwap}
          disabled={!canSwap}
          aria-label={tt("tdelivere.swap")}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M7 4v13M7 4 4 7M7 4l3 3" />
            <path d="M17 20V7M17 20l3-3M17 20l-3-3" />
          </svg>
        </button>
      </section>

      {recent.length > 0 && (
        <section className="tdv-section" aria-label={tt("tdelivere.recentTitle")}>
          <h2 className="tdv-section-title">{tt("tdelivere.recentTitle")}</h2>
          <ul className="tdv-place-list">
            {recent.map((place, i) => (
              <PlaceRow
                key={place.id ?? `${place.lat},${place.lng},${i}`}
                place={place}
                icon="history"
                onPickPlace={onPickPlace}
              />
            ))}
          </ul>
        </section>
      )}

      {favorites.length > 0 && (
        <section className="tdv-section" aria-label={tt("tdelivere.favoritesTitle")}>
          <h2 className="tdv-section-title">{tt("tdelivere.favoritesTitle")}</h2>
          <ul className="tdv-place-list">
            {favorites.map((place, i) => (
              <PlaceRow
                key={place.id ?? `${place.lat},${place.lng},${i}`}
                place={place}
                icon="bookmark"
                onPickPlace={onPickPlace}
              />
            ))}
          </ul>
        </section>
      )}

      {recent.length === 0 && favorites.length === 0 && (
        <p className="tdv-places-empty">{tt("tdelivere.placesEmpty")}</p>
      )}

      <button type="button" className="tdv-friend-bar" onClick={onFriendLocation}>
        <span className="tdv-friend-icon">
          <ServiceIcon name="users" size={21} />
        </span>
        <span className="tdv-friend-main">
          <strong>
            {tt("tdelivere.friendTitle")}
            <span className="tdv-new-badge">{tt("tdelivere.newBadge")}</span>
          </strong>
          <small>{tt("tdelivere.friendDesc")}</small>
        </span>
        <ServiceIcon name="chevron" size={19} />
      </button>

      {voucherList.length > 0 && (
        <section className="tdv-section" aria-label={tt("tdelivere.voucherTitle")}>
          <h2 className="tdv-section-title">{tt("tdelivere.voucherTitle")}</h2>
          <div className="tdv-voucher-list">
            {voucherList.map((promo, i) => {
              const forDelivere = promoAppliesToService(promo, "dmotor");
              const title =
                lang === "en" ? promo.title_en || promo.title : promo.title;
              const badge = lang === "en" ? promo.badge_en || promo.badge : promo.badge;
              const serviceLabel =
                lang === "en" ? promo.serviceLabel_en || promo.serviceLabel : promo.serviceLabel;
              const validity =
                lang === "en" ? promo.validity_en || promo.validity : promo.validity;
              return (
                <article
                  key={promo.id || i}
                  className={`tdv-voucher-card${forDelivere ? "" : " tdv-voucher-card--off"}`}
                >
                  <span className="tdv-voucher-icon">
                    <ServiceIcon name="percent" size={24} />
                  </span>
                  <span className="tdv-voucher-main">
                    <span className="tdv-voucher-title-row">
                      <strong>{title}</strong>
                      {badge && <span className="tdv-voucher-badge">{badge}</span>}
                    </span>
                    <small>
                      {tt("tdelivere.voucherMin", { price: formatRupiah(promo.minOrder) })}
                      {serviceLabel ? ` · ${serviceLabel}` : ""}
                    </small>
                    <small className="tdv-voucher-scope">
                      {forDelivere
                        ? tt("tdelivere.voucherForDelivere")
                        : tt("tdelivere.voucherNotDelivere")}
                      {validity ? ` · ${validity}` : ""}
                    </small>
                  </span>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="tdv-section" aria-label={tt("tdelivere.helpTitle")}>
        <h2 className="tdv-section-title">{tt("tdelivere.helpTitle")}</h2>
        <p className="tdv-section-sub">{tt("tdelivere.helpSubtitle")}</p>
        <div className="tdv-help-track">
          {HELP_CARDS.map((card) => (
            <article key={card.titleKey} className="tdv-help-card">
              <span className="tdv-help-icon">
                <ServiceIcon name={card.icon} size={26} />
              </span>
              <h3>{tt(card.titleKey)}</h3>
              <p>{tt(card.descKey)}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
