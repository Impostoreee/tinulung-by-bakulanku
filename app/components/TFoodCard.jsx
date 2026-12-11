"use client";
// Kartu warung T-Food + chip saring + daftar (Paket A,
// 11 Des 2026). Data kartu = hasil enrichMerchant()
// (app/lib/tfood-client.js) dari GET /food/merchants asli:
// foto asli (placeholder gradasi + inisial bila tidak ada/gagal
// muat), rating asli hanya bila rating_count > 0, rentang harga
// menu asli, kategori menu asli, promo warung asli, ongkir +
// menit + jarak estimasi garis lurus hanya bila koordinat ada,
// "Tutup dalam X mnt" dari jam operasional asli. Kartu menaut ke
// /t-food/[id] (halaman warung Paket B).
import { useState } from "react";
import Link from "next/link";
import ServiceIcon from "./ServiceIcon";
import { useTfoodT } from "./TFoodShared";
import { formatRupiah, matchedMenu } from "../lib/tfood-client";

function initialOf(name) {
  const clean = String(name || "").trim();
  return clean ? clean.charAt(0).toUpperCase() : "T";
}

function MerchantPhoto({ merchant, className }) {
  const { tt } = useTfoodT();
  const [failed, setFailed] = useState(false);
  const showPhoto = merchant.foto_url && !failed;
  return (
    <span className={className}>
      {showPhoto ? (
        // Foto warung asli dari API (bytea/URL merchant) — <img>
        // biasa seperti kartu merchant Beranda, bukan next/image
        // (domain foto tidak tetap).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={merchant.foto_url}
          alt={tt("tfood.photoAlt", { name: merchant.nama || "" })}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="tf-photo-placeholder" aria-hidden="true">
          <span className="tf-photo-initial">{initialOf(merchant.nama)}</span>
          <ServiceIcon name="food" size={22} />
        </span>
      )}
      {merchant.closingIn != null && (
        <span className="tf-photo-closing">
          <ServiceIcon name="clock" size={13} />
          {tt("tfood.closingSoon", { n: merchant.closingIn })}
        </span>
      )}
    </span>
  );
}

function formatRating(value, lang) {
  const text = Number(value).toFixed(1);
  return lang === "en" ? text : text.replace(".", ",");
}

function formatKm(value, lang) {
  const text = Number(value).toFixed(1);
  return lang === "en" ? text : text.replace(".", ",");
}

function MerchantMeta({ merchant, query }) {
  const { lang, tt } = useTfoodT();
  const hit = matchedMenu(merchant, query);
  const priceText =
    merchant.minPrice == null
      ? tt("tfood.noMenu")
      : merchant.maxPrice > merchant.minPrice
        ? `${formatRupiah(merchant.minPrice)}–${formatRupiah(merchant.maxPrice)}`
        : formatRupiah(merchant.minPrice);
  return (
    <>
      <span className="tf-card-meta">
        {merchant.ratingAvg != null && (
          <span className="tf-card-rating">
            <ServiceIcon name="star" size={14} />
            {formatRating(merchant.ratingAvg, lang)}
            <small>({merchant.ratingCount})</small>
          </span>
        )}
        <span className="tf-card-open">
          <span className="tf-card-open-dot" aria-hidden="true" />
          {tt("tfood.openNow")}
        </span>
        <span className="tf-card-price">{priceText}</span>
      </span>
      {(merchant.categories.length > 0 || merchant.alamat) && (
        <span className="tf-card-sub">
          {merchant.categories.length > 0
            ? merchant.categories.slice(0, 3).join(" · ")
            : merchant.alamat}
        </span>
      )}
      {hit && (
        <span className="tf-card-hit">
          {hit.nama} · {formatRupiah(hit.harga)}
        </span>
      )}
      <span className="tf-card-delivery">
        <ServiceIcon name="motor" size={16} />
        <span>
          {merchant.ongkir != null
            ? tt("tfood.ongkirEstimate", { price: formatRupiah(merchant.ongkir) })
            : tt("tfood.ongkirLater")}
        </span>
        {merchant.etaMinutes != null && (
          <span className="tf-card-eta">
            <ServiceIcon name="clock" size={14} />
            {tt("tfood.eta", { n: merchant.etaMinutes })}
          </span>
        )}
        {merchant.distanceKm != null && (
          <span className="tf-card-distance">
            {tt("tfood.distance", { km: formatKm(merchant.distanceKm, lang) })}
          </span>
        )}
      </span>
      {merchant.bestPromo && (
        <span className="tf-card-promo">
          <ServiceIcon name="percent" size={14} />
          <span>
            {merchant.bestPromo.nama
              ? `${merchant.bestPromo.nama} · ${tt("tfood.promoOff", { percent: merchant.bestPromo.persen_diskon })}`
              : tt("tfood.promoOff", { percent: merchant.bestPromo.persen_diskon })}
            {Number(merchant.bestPromo.min_belanja) > 0
              ? ` · ${tt("tfood.promoMin", { price: formatRupiah(merchant.bestPromo.min_belanja) })}`
              : ""}
          </span>
        </span>
      )}
    </>
  );
}

// Kartu daftar vertikal (Beranda + Terdekat): foto kiri, info kanan.
export function TFoodCard({ merchant, query = "" }) {
  return (
    <Link href={`/t-food/${merchant.id}`} className="tf-card">
      <MerchantPhoto merchant={merchant} className="tf-card-photo" />
      <span className="tf-card-body">
        <span className="tf-card-name">{merchant.nama}</span>
        <MerchantMeta merchant={merchant} query={query} />
      </span>
    </Link>
  );
}

// Kartu horizontal "Pilihan untukmu": foto atas, info di bawah.
export function TFoodCardHorizontal({ merchant }) {
  return (
    <Link href={`/t-food/${merchant.id}`} className="tf-card-h">
      <MerchantPhoto merchant={merchant} className="tf-card-h-photo" />
      <span className="tf-card-body">
        <span className="tf-card-name">{merchant.nama}</span>
        <MerchantMeta merchant={merchant} query="" />
      </span>
    </Link>
  );
}

export const TFOOD_CHIPS = [
  { id: "all", labelKey: "tfood.chipAll" },
  { id: "under5k", labelKey: "tfood.chipUnder5k" },
  { id: "menu30k", labelKey: "tfood.chipMenu30k" },
  { id: "nearest", labelKey: "tfood.chipNearest" },
];

export function TFoodChips({ chip, onChange }) {
  const { tt } = useTfoodT();
  return (
    <div className="tf-chips" role="group" aria-label={tt("tfood.listTitle")}>
      {TFOOD_CHIPS.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`tf-chip${chip === item.id ? " tf-chip--on" : ""}`}
          aria-pressed={chip === item.id}
          onClick={() => onChange(item.id)}
        >
          {tt(item.labelKey)}
        </button>
      ))}
    </div>
  );
}

// Keadaan kosong/gagal/memuat daftar — gaya sama di Beranda +
// Terdekat, tanpa warung contoh.
export function TFoodListState({ kind, onRetry, onReset, onSetLocation }) {
  const { tt } = useTfoodT();
  if (kind === "loading") {
    return (
      <div className="tf-state" aria-busy="true">
        <p className="tf-state-desc" role="status">{tt("tfood.loading")}</p>
        <div className="tf-skeleton" aria-hidden="true" />
        <div className="tf-skeleton" aria-hidden="true" />
        <div className="tf-skeleton" aria-hidden="true" />
      </div>
    );
  }
  if (kind === "error") {
    return (
      <div className="tf-state">
        <span className="tf-state-icon"><ServiceIcon name="food" size={30} /></span>
        <h3 className="tf-state-title">{tt("tfood.loadErrorTitle")}</h3>
        <p className="tf-state-desc">{tt("tfood.loadErrorDesc")}</p>
        {onRetry && (
          <button type="button" className="tf-state-btn" onClick={onRetry}>
            {tt("tfood.retry")}
          </button>
        )}
      </div>
    );
  }
  if (kind === "under5k-location") {
    return (
      <div className="tf-state">
        <span className="tf-state-icon"><ServiceIcon name="pin" size={30} /></span>
        <h3 className="tf-state-title">{tt("tfood.emptySearchTitle")}</h3>
        <p className="tf-state-desc">{tt("tfood.under5kNeedLocation")}</p>
        {onSetLocation && (
          <button type="button" className="tf-state-btn" onClick={onSetLocation}>
            {tt("tfood.setLocation")}
          </button>
        )}
      </div>
    );
  }
  if (kind === "no-match") {
    return (
      <div className="tf-state">
        <span className="tf-state-icon"><ServiceIcon name="search" size={30} /></span>
        <h3 className="tf-state-title">{tt("tfood.emptySearchTitle")}</h3>
        <p className="tf-state-desc">{tt("tfood.emptySearchDesc")}</p>
        {onReset && (
          <button type="button" className="tf-state-btn" onClick={onReset}>
            {tt("tfood.resetFilter")}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="tf-state">
      <span className="tf-state-icon"><ServiceIcon name="food" size={30} /></span>
      <h3 className="tf-state-title">{tt("tfood.emptyTitle")}</h3>
      <p className="tf-state-desc">{tt("tfood.emptyDesc")}</p>
      {onSetLocation && (
        <button type="button" className="tf-state-btn" onClick={onSetLocation}>
          {tt("tfood.setLocation")}
        </button>
      )}
    </div>
  );
}
