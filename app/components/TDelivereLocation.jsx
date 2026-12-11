"use client";
// Layar lokasi T-Delivere (Paket A, 11 Des 2026) — "Ambil paket
// di mana?" / "Mau kirim paket ke mana?" mengikuti pratinjau
// artifact pratinjau-t-delivere: kartu dua kolom (pickup di atas,
// tujuan di bawah, yang aktif disorot + input pencarian), tombol
// tukar, bar "Minta lokasi dari temanmu" (label Baru), chip
// "Pilih lewat peta" + "Tambah tujuan" (maks 5 stop, jumlah
// tampil), Alamat favorit + Selengkapnya, Alamat terakhir, dan
// saran alamat TomTom asli dari ketikan (geocodeAddress,
// debounce 450 ms, jarak dari bias/pickup bila ada). TANPA menu
// bawah, judul rata kiri, ikon SVG inline, target sentuh >= 44px,
// kolom maks 560px, tema terang+malam (app/ui-tdelivere.css,
// prefix kelas tdv-).
//
// Kontrak props (koordinator yang merangkai di TDelivereApp):
//   lang: "id" | "en"
//   mode: "pickup" | "destination" — kolom aktif yang dicari
//   pickup / destination: { address, lat, lng } | null
//   stops: [{ id?, label?, name?, address, lat, lng }] (maks 5)
//   recentPlaces / savedPlaces: bentuk sama seperti stops
//   bias: { lat, lng } | null — titik acuan jarak saran;
//     fallback pickup, lalu destination
//   onBack(), onSelect(place), onSwap(), onAddStop(),
//   onFriendLocation()
// onSelect selalu menerima { address, lat, lng, label? } dengan
// koordinat valid. Data asli saja: favorit/terakhir dari props,
// saran dari TomTom; bagian kosong tampil sebagai catatan kosong
// jujur ringkas, bukan alamat karangan. Pemilih peta memakai
// TomTomMap yang ada (pickMode + onMapClick) dalam sheet dengan
// pin hasil ketukan + konfirmasi; label titik dari
// reverseGeocode (tomtom.js), fallback teks kamus bila alamat
// tidak ditemukan — koordinat ketukan tetap yang dipakai.
import { useEffect, useRef, useState } from "react";
import ServiceIcon from "./ServiceIcon";
import TomTomMap from "./TomTomMap";
import { distanceMeters, geocodeAddress, reverseGeocode } from "../lib/tomtom";
import { tdelivereHomeDict } from "../lib/i18n/tdelivere-home";

const MAX_STOPS = 5;
const FAVORITES_PREVIEW = 3;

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

function toSelectPlace(place) {
  const out = { address: place.address, lat: place.lat, lng: place.lng };
  if (place.label) out.label = place.label;
  return out;
}

function formatDistance(tt, meters) {
  if (!Number.isFinite(meters)) return null;
  if (meters < 1000) return tt("tdelivere.distanceM", { n: Math.round(meters) });
  const km = (meters / 1000).toFixed(1).replace(".", ",");
  return tt("tdelivere.distanceKm", { n: km });
}

function PlaceRow({ place, icon, onSelect }) {
  const title = place.label || place.address;
  return (
    <li>
      <button
        type="button"
        className="tdv-place-row"
        onClick={() => onSelect(toSelectPlace(place))}
      >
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

// Sheet pemilih peta: TomTomMap yang ada, ketuk untuk menaruh
// titik, label dari reverse geocode, konfirmasi -> onSelect.
function MapSheet({ open, mode, pickup, destination, onClose, onSelect, tt }) {
  const [point, setPoint] = useState(null); // { lat, lng }
  const [pointLabel, setPointLabel] = useState(null);
  const [labelState, setLabelState] = useState("idle"); // idle|loading|done
  const seqRef = useRef(0);

  useEffect(() => {
    if (!open) return undefined;
    setPoint(null);
    setPointLabel(null);
    setLabelState("idle");
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const dark =
    typeof document !== "undefined" &&
    document.documentElement?.dataset?.theme === "dark";
  const mapPickup = pickup ? { lat: pickup.lat, lon: pickup.lng, label: pickup.address } : null;
  const mapDest = destination
    ? { lat: destination.lat, lon: destination.lng, label: destination.address }
    : null;
  // Titik ketukan ditampilkan sebagai marker kolom aktif.
  const shownPickup =
    mode === "pickup" && point ? { lat: point.lat, lon: point.lng, label: pointLabel || "" } : mapPickup;
  const shownDest =
    mode === "destination" && point
      ? { lat: point.lat, lon: point.lng, label: pointLabel || "" }
      : mapDest;

  async function handleMapClick(next) {
    const lat = Number(next?.lat);
    const lng = Number(next?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    seqRef.current += 1;
    const seq = seqRef.current;
    setPoint({ lat, lng });
    setPointLabel(null);
    setLabelState("loading");
    const found = await reverseGeocode(lat, lng).catch(() => null);
    if (seqRef.current !== seq) return;
    setPointLabel(found?.label || found?.short || null);
    setLabelState("done");
  }

  function handleConfirm() {
    if (!point) return;
    onSelect({
      address: pointLabel || tt("tdelivere.mapPointFallback"),
      lat: point.lat,
      lng: point.lng,
    });
  }

  return (
    <div className="tdv-sheet-backdrop" onClick={onClose}>
      <div
        className="tdv-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={tt(mode === "pickup" ? "tdelivere.mapTitlePickup" : "tdelivere.mapTitleDestination")}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="tdv-sheet-handle" aria-hidden="true" />
        <div className="tdv-sheet-head">
          <h2 className="tdv-sheet-title">
            {tt(mode === "pickup" ? "tdelivere.mapTitlePickup" : "tdelivere.mapTitleDestination")}
          </h2>
          <button
            type="button"
            className="tdv-sheet-close"
            onClick={onClose}
            aria-label={tt("tdelivere.mapClose")}
          >
            <ServiceIcon name="plus" size={20} className="tdv-icon-close" />
          </button>
        </div>
        <p className="tdv-sheet-hint">{tt("tdelivere.mapHint")}</p>
        <div className="tdv-map-wrap">
          <TomTomMap
            pickup={shownPickup}
            dest={shownDest}
            route={null}
            height={320}
            dark={dark}
            pickMode={mode === "pickup" ? "pickup" : "dest"}
            onMapClick={handleMapClick}
          />
        </div>
        <p className="tdv-map-point" role="status">
          <ServiceIcon name="pin" size={17} />
          <span>
            {!point
              ? tt("tdelivere.mapPointEmpty")
              : labelState === "loading"
                ? tt("tdelivere.mapPointLoading")
                : pointLabel || tt("tdelivere.mapPointFallback")}
          </span>
        </p>
        <button
          type="button"
          className="tdv-map-confirm"
          onClick={handleConfirm}
          disabled={!point || labelState === "loading"}
        >
          {tt("tdelivere.mapConfirm")}
        </button>
      </div>
    </div>
  );
}

export default function TDelivereLocation({
  lang = "id",
  mode = "destination",
  pickup = null,
  destination = null,
  stops = [],
  recentPlaces = [],
  savedPlaces = [],
  onBack,
  onSwitchMode,
  pickupLocating = false,
  onSelect,
  onSwap,
  onAddStop,
  onFriendLocation,
  bias = null,
}) {
  const tt = makeT(lang);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searchState, setSearchState] = useState("idle"); // idle|loading|done
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const timerRef = useRef(null);
  const abortRef = useRef(null);
  const seqRef = useRef(0);
  const inputRef = useRef(null);

  const pickupPlace = normalizePlace(pickup);
  const destinationPlace = normalizePlace(destination);
  const stopList = normalizePlaces(stops).slice(0, MAX_STOPS);
  const stopCount = Array.isArray(stops) ? stops.length : 0;
  const favorites = normalizePlaces(savedPlaces);
  const recent = normalizePlaces(recentPlaces).slice(0, 5);
  const canSwap = Boolean(pickupPlace && destinationPlace);
  const canAddStop = stopCount < MAX_STOPS;
  const searching = query.trim().length >= 3;

  const biasPoint = (() => {
    const fromBias =
      bias && Number.isFinite(Number(bias.lat)) && Number.isFinite(Number(bias.lng))
        ? { lat: Number(bias.lat), lon: Number(bias.lng) }
        : null;
    if (fromBias) return fromBias;
    if (pickupPlace) return { lat: pickupPlace.lat, lon: pickupPlace.lng };
    if (destinationPlace) return { lat: destinationPlace.lat, lon: destinationPlace.lng };
    return null;
  })();

  useEffect(() => {
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 60);
    return () => {
      clearTimeout(focusTimer);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, [mode]);

  // Ganti mode (koordinator) = pencarian baru untuk kolom aktif.
  useEffect(() => {
    setQuery("");
    setResults([]);
    setSearchState("idle");
    seqRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (abortRef.current) abortRef.current.abort();
  }, [mode]);

  function handleQueryChange(value) {
    setQuery(value);
    seqRef.current += 1;
    const seq = seqRef.current;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (abortRef.current) abortRef.current.abort();
    const q = value.trim();
    if (q.length < 3) {
      setResults([]);
      setSearchState("idle");
      return;
    }
    setSearchState("loading");
    timerRef.current = setTimeout(async () => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const found = await geocodeAddress(q, ctrl.signal).catch(() => []);
      if (seqRef.current !== seq) return;
      setResults(Array.isArray(found) ? found : []);
      setSearchState("done");
    }, 450);
  }

  function routeRow(rowMode) {
    const isActive = mode === rowMode;
    const place = rowMode === "pickup" ? pickupPlace : destinationPlace;
    const label = tt(
      rowMode === "pickup" ? "tdelivere.pickupLabel" : "tdelivere.destinationLabel",
    );
    const placeholder = tt(
      rowMode === "pickup"
        ? "tdelivere.pickupPlaceholder"
        : "tdelivere.destinationPlaceholder",
    );
    // "Lokasi saya" + nama jalan asli (default GPS, pola wizard);
    // akurasi buruk ditandai jujur ±X m.
    const mineTitle = place?.mine
      ? tt("tdelivere.myLocation") +
        (place.accuracy != null && place.accuracy > 100
          ? ` · ${tt("tdelivere.distanceM", { n: Math.round(place.accuracy) })}`
          : "")
      : null;
    const mainText = place
      ? mineTitle || place.label || place.address
      : rowMode === "pickup" && pickupLocating
        ? tt("tdelivere.locating")
        : placeholder;
    const subText =
      place?.mine && place.address && place.address !== mainText ? place.address : null;
    const rowContent = (
      <>
        {rowMode === "pickup" ? (
          <span className="tdv-route-dot tdv-route-dot--pickup" aria-hidden="true" />
        ) : (
          <span className="tdv-route-pin" aria-hidden="true">
            <ServiceIcon name="pin" size={20} />
          </span>
        )}
        <span className="tdv-loc-main">
          <small>{label}</small>
          {isActive ? (
            <span className="tdv-loc-input-wrap">
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(event) => handleQueryChange(event.target.value)}
                placeholder={place ? (mineTitle ? `${mineTitle} — ${place.address}` : place.label || place.address) : mainText}
                aria-label={tt(
                  rowMode === "pickup"
                    ? "tdelivere.pickupSearchPlaceholder"
                    : "tdelivere.destinationSearchPlaceholder",
                )}
                autoComplete="off"
              />
              {query && (
                <button
                  type="button"
                  className="tdv-loc-clear"
                  onClick={() => handleQueryChange("")}
                  aria-label={tt("tdelivere.clearSearch")}
                >
                  <ServiceIcon name="plus" size={17} className="tdv-icon-close" />
                </button>
              )}
            </span>
          ) : (
            <>
              <strong className={place ? undefined : "tdv-route-placeholder"}>{mainText}</strong>
              {subText && <span className="tdv-loc-sub">{subText}</span>}
            </>
          )}
        </span>
      </>
    );
    // Baris aktif = input pencarian; baris lain HARUS bisa diklik
    // untuk berpindah kolom (bug Andrea 12 Des 01:28: baris jemput
    // tidak bisa diklik saat mencari tujuan). Target >= 44px.
    if (isActive) {
      return <div className="tdv-loc-row tdv-loc-row--active">{rowContent}</div>;
    }
    return (
      <button
        type="button"
        className="tdv-loc-row tdv-loc-row--button"
        onClick={() => onSwitchMode && onSwitchMode(rowMode)}
        aria-label={label}
      >
        {rowContent}
      </button>
    );
  }

  const visibleFavorites = favoritesOpen
    ? favorites
    : favorites.slice(0, FAVORITES_PREVIEW);

  return (
    <div className="tdv-page tdv-page--location">
      <header className="tdv-loc-header">
        <button
          type="button"
          className="tdv-loc-back"
          onClick={onBack}
          aria-label={tt("tdelivere.back")}
        >
          <ServiceIcon name="back" size={22} />
        </button>
        <h1 className="tdv-loc-title">
          {tt(mode === "pickup" ? "tdelivere.pickupQuestion" : "tdelivere.destinationQuestion")}
        </h1>
      </header>

      <section className="tdv-loc-card" aria-label={tt("tdelivere.title")}>
        <div className="tdv-loc-rows">
          {routeRow("pickup")}
          <span className="tdv-route-line tdv-route-line--loc" aria-hidden="true" />
          {routeRow("destination")}
          {stopList.map((stop, i) => (
            <div key={stop.id ?? `${stop.lat},${stop.lng},${i}`} className="tdv-loc-row tdv-loc-row--stop">
              <span className="tdv-route-dot tdv-route-dot--stop" aria-hidden="true" />
              <span className="tdv-loc-main">
                <small>{tt("tdelivere.stopLabel", { n: i + 1 })}</small>
                <strong>{stop.label || stop.address}</strong>
              </span>
            </div>
          ))}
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

      <div className="tdv-chip-row">
        <button type="button" className="tdv-chip" onClick={() => setMapOpen(true)}>
          <ServiceIcon name="pin" size={18} />
          {tt("tdelivere.pickOnMap")}
        </button>
        <button
          type="button"
          className="tdv-chip"
          onClick={onAddStop}
          disabled={!canAddStop}
          aria-label={canAddStop ? tt("tdelivere.addStop") : tt("tdelivere.addStopFull")}
        >
          <ServiceIcon name="plus" size={18} />
          {tt("tdelivere.addStopCount", { n: Math.min(stopCount, MAX_STOPS) })}
        </button>
      </div>
      {!canAddStop && <p className="tdv-hint">{tt("tdelivere.addStopFull")}</p>}

      {query.trim().length > 0 && !searching && (
        <p className="tdv-hint">{tt("tdelivere.searchHint")}</p>
      )}

      {searching ? (
        <section className="tdv-section" aria-label={tt("tdelivere.suggestionsTitle")}>
          <h2 className="tdv-section-title">{tt("tdelivere.suggestionsTitle")}</h2>
          {searchState === "loading" && (
            <p className="tdv-hint" role="status">{tt("tdelivere.searching")}</p>
          )}
          {searchState === "done" && results.length === 0 && (
            <p className="tdv-hint" role="status">{tt("tdelivere.searchEmpty")}</p>
          )}
          {results.length > 0 && (
            <ul className="tdv-place-list">
              {results.map((result) => {
                const distance = biasPoint
                  ? formatDistance(
                      tt,
                      distanceMeters(biasPoint, { lat: result.lat, lon: result.lon }),
                    )
                  : null;
                return (
                  <li key={`${result.lat},${result.lon},${result.label}`}>
                    <button
                      type="button"
                      className="tdv-place-row"
                      onClick={() =>
                        onSelect({
                          address: result.label,
                          label: result.short || undefined,
                          lat: result.lat,
                          lng: result.lon,
                        })
                      }
                    >
                      <span className="tdv-place-icon">
                        <ServiceIcon name="pin" size={19} />
                      </span>
                      <span className="tdv-place-main">
                        <strong>{result.short || result.label}</strong>
                        <small>{result.label}</small>
                      </span>
                      {distance && <span className="tdv-place-distance">{distance}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        <>
          <section className="tdv-section" aria-label={tt("tdelivere.favoritesTitle")}>
            <div className="tdv-section-head">
              <h2 className="tdv-section-title">{tt("tdelivere.favoritesTitle")}</h2>
              {favorites.length > FAVORITES_PREVIEW && (
                <button
                  type="button"
                  className="tdv-section-link"
                  onClick={() => setFavoritesOpen((prev) => !prev)}
                  aria-expanded={favoritesOpen}
                >
                  {tt(favoritesOpen ? "tdelivere.seeLess" : "tdelivere.seeMore")}
                </button>
              )}
            </div>
            {favorites.length === 0 ? (
              <p className="tdv-hint">{tt("tdelivere.favoritesEmpty")}</p>
            ) : (
              <ul className="tdv-place-list">
                {visibleFavorites.map((place, i) => (
                  <PlaceRow
                    key={place.id ?? `${place.lat},${place.lng},${i}`}
                    place={place}
                    icon="bookmark"
                    onSelect={onSelect}
                  />
                ))}
              </ul>
            )}
          </section>

          <section className="tdv-section" aria-label={tt("tdelivere.recentTitle")}>
            <h2 className="tdv-section-title">{tt("tdelivere.recentTitle")}</h2>
            {recent.length === 0 ? (
              <p className="tdv-hint">{tt("tdelivere.recentEmpty")}</p>
            ) : (
              <ul className="tdv-place-list">
                {recent.map((place, i) => (
                  <PlaceRow
                    key={place.id ?? `${place.lat},${place.lng},${i}`}
                    place={place}
                    icon="history"
                    onSelect={onSelect}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <MapSheet
        open={mapOpen}
        mode={mode}
        pickup={pickupPlace}
        destination={destinationPlace}
        onClose={() => setMapOpen(false)}
        onSelect={(place) => {
          setMapOpen(false);
          onSelect(place);
        }}
        tt={tt}
      />
    </div>
  );
}
