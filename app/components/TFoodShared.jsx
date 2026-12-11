"use client";
// Komponen + hook bersama T-Food (Paket A, 11 Des 2026), diekspor
// untuk dipakai paket T-Food lain:
//   useTfoodT()          — teks tfood.* lewat useLanguage() yang
//                          ada; fallback langsung ke kamus tfood.js
//                          sampai koordinator mendaftarkannya di
//                          app/lib/i18n/index.js.
//   useTFoodAuthGate()   — gerbang masuk halaman customer T-Food:
//                          sesi server diperiksa (syncSessionFromServer,
//                          pola Beranda); tamu pasti dialihkan ke
//                          /masuk; server tak terjangkau + cache sesi
//                          ada = tetap masuk; tanpa keduanya =
//                          keadaan "unknown" (UI menampilkan coba
//                          lagi, bukan mengusir pelanggan sah).
//   useTFoodDestination()— lokasi antar aktif + sheet-nya.
//   TFoodLocationSheet   — sheet Pilih lokasi: cari alamat TomTom
//                          (geocodeAddress), Lokasiku GPS
//                          (locatePrecise), alamat tersimpan asli
//                          (GET /places lewat fetchSavedPlaces).
//                          Pilihan disimpan saveTFoodDestination()
//                          ke sessionStorage
//                          tinulung-tfood-destination {label,lat,lng}.
//   TFoodCategoryIcon    — ikon SVG garis per kategori kuliner.
// Kelas CSS semuanya prefix tf- di app/ui-tfood.css.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";
import { fetchSavedPlaces } from "./savedPlaces";
import { tfoodDict } from "../lib/i18n/tfood";
import { getSession, syncSessionFromServer } from "../lib/dashboard";
import { geocodeAddress, locatePrecise } from "../lib/tomtom";
import {
  latOrNull,
  lngOrNull,
  readTFoodDestination,
  saveTFoodDestination,
  TFOOD_DESTINATION_EVENT,
} from "../lib/tfood-client";

export function useTfoodT() {
  const { lang, t } = useLanguage();
  const tt = useCallback(
    (key, vars) => {
      let text = t(key);
      if (text === key) {
        text = tfoodDict[lang]?.[key] ?? tfoodDict.id[key] ?? key;
      }
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replaceAll(`{${name}}`, String(value));
        }
      }
      return text;
    },
    [lang, t],
  );
  return { lang, tt };
}

// "checking" | "signed-in" | "unknown" (tamu tidak pernah sampai
// ke UI: langsung dialihkan /masuk).
export function useTFoodAuthGate() {
  const router = useRouter();
  const [status, setStatus] = useState("checking");
  useEffect(() => {
    let cancelled = false;
    syncSessionFromServer().then((result) => {
      if (cancelled) return;
      if (result.status === "guest") {
        router.replace("/masuk");
        return;
      }
      if (result.status === "signed-in" || getSession()) {
        setStatus("signed-in");
        return;
      }
      setStatus("unknown");
    });
    return () => {
      cancelled = true;
    };
  }, [router]);
  return status;
}

export function useTFoodDestination() {
  const [destination, setDestination] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    setDestination(readTFoodDestination());
    const onChanged = () => setDestination(readTFoodDestination());
    window.addEventListener(TFOOD_DESTINATION_EVENT, onChanged);
    return () => window.removeEventListener(TFOOD_DESTINATION_EVENT, onChanged);
  }, []);
  const choose = useCallback((next) => {
    const saved = saveTFoodDestination(next);
    if (saved) setDestination(saved);
    setSheetOpen(false);
    return saved;
  }, []);
  return {
    destination,
    sheetOpen,
    openSheet: useCallback(() => setSheetOpen(true), []),
    closeSheet: useCallback(() => setSheetOpen(false), []),
    chooseDestination: choose,
  };
}

// Ikon kategori kuliner: SVG garis sederhana (currentColor),
// bukan emoji. Nama = id kategori di TFOOD_CATEGORIES.
const CATEGORY_PATHS = {
  jajanan: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="9" cy="9.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="8.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="14.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="14" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  "nasi-goreng": (
    <>
      <path d="M4 12h16a8 8 0 0 1-16 0Z" />
      <path d="M8 8c0-1.5 1.5-1.5 1.5-3" />
      <path d="M12.5 8c0-1.5 1.5-1.5 1.5-3" />
      <path d="M3 20h18" />
    </>
  ),
  "cepat-saji": (
    <>
      <path d="M4 10a8 6 0 0 1 16 0Z" />
      <path d="M3.5 13.5h17" />
      <path d="M4 17a8 4.5 0 0 0 16 0Z" />
    </>
  ),
  minuman: (
    <>
      <path d="M6 3h12l-1.5 18h-9Z" />
      <path d="M6.8 9h10.4" />
      <path d="m13 3 2-1.5" />
    </>
  ),
  korea: (
    <>
      <path d="M4 13h16a8 7 0 0 1-16 0Z" />
      <path d="m14 4 7-2" />
      <path d="m15.5 7 6.5-2.5" />
      <path d="M9 20h6" />
    </>
  ),
  "aneka-nasi": (
    <>
      <path d="M5 13a7 5.5 0 0 1 14 0Z" />
      <path d="M3 16.5h18" />
      <path d="M5 20h14" />
    </>
  ),
  martabak: (
    <>
      <rect x="4" y="7" width="16" height="11" rx="2" />
      <path d="M4 12h16" />
      <path d="M9 7v11M15 7v11" />
    </>
  ),
  "bakso-soto": (
    <>
      <path d="M3.5 12h17a8.5 7.5 0 0 1-17 0Z" />
      <circle cx="9" cy="9" r="2.2" />
      <circle cx="15" cy="9" r="2.2" />
      <path d="M8 21h8" />
    </>
  ),
  sweets: (
    <>
      <path d="M7 10h10l-1.6 10H8.6Z" />
      <path d="M6.5 10a3.5 3.5 0 0 1 2-3.2A4 4 0 0 1 12 4a4 4 0 0 1 3.5 2.8 3.5 3.5 0 0 1 2 3.2Z" />
      <circle cx="12" cy="2.8" r="1" />
    </>
  ),
  bakmie: (
    <>
      <path d="M4 14h16a8 6.5 0 0 1-16 0Z" />
      <path d="M7 14c0-3 2-3 2-6M11 14c0-3 2-3 2-6M15 14c0-3 2-3 2-6" />
      <path d="M8 21h8" />
    </>
  ),
};

export function TFoodCategoryIcon({ id, size = 26 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {CATEGORY_PATHS[id] || CATEGORY_PATHS.jajanan}
    </svg>
  );
}

// Sheet Pilih lokasi antar. Props: open, current ({label,lat,lng}
// | null), onClose(), onSelect({label,lat,lng}).
export function TFoodLocationSheet({ open, current, onClose, onSelect }) {
  const { tt } = useTfoodT();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searchState, setSearchState] = useState("idle"); // idle|loading|done
  const [saved, setSaved] = useState([]);
  const [gpsState, setGpsState] = useState("idle"); // idle|busy|denied|error
  const timerRef = useRef(null);
  const abortRef = useRef(null);
  const seqRef = useRef(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setQuery("");
    setResults([]);
    setSearchState("idle");
    setGpsState("idle");
    let cancelled = false;
    fetchSavedPlaces().then((r) => {
      if (!cancelled) setSaved(r.status === "ok" ? r.places : []);
    });
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKey);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, [open, onClose]);

  if (!open) return null;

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
      setResults(found);
      setSearchState("done");
    }, 500);
  }

  async function handleGps() {
    setGpsState("busy");
    const result = await locatePrecise(tt("tfood.sheetGps")).catch(() => ({
      error: "unavailable",
    }));
    if (result.place) {
      onSelect({
        label: result.place.street || result.place.short || result.place.label,
        lat: result.place.lat,
        lng: result.place.lon,
      });
      return;
    }
    setGpsState(result.error === "denied" ? "denied" : "error");
  }

  const savedWithCoords = saved
    .map((place) => ({
      ...place,
      latNum: latOrNull(place.lat),
      lngNum: lngOrNull(place.lng),
    }))
    .filter((place) => place.latNum != null && place.lngNum != null);

  return (
    <div className="tf-sheet-backdrop" onClick={onClose}>
      <div
        className="tf-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={tt("tfood.sheetTitle")}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="tf-sheet-handle" aria-hidden="true" />
        <div className="tf-sheet-head">
          <h2 className="tf-sheet-title">{tt("tfood.sheetTitle")}</h2>
          <button
            type="button"
            className="tf-sheet-close"
            onClick={onClose}
            aria-label={tt("tfood.sheetClose")}
          >
            <ServiceIcon name="plus" size={20} className="tf-icon-close" />
          </button>
        </div>

        {current?.label && (
          <p className="tf-sheet-current">
            <ServiceIcon name="pin" size={16} />
            <span>
              <small>{tt("tfood.sheetCurrent")}</small>
              {current.label}
            </span>
          </p>
        )}

        <label className="tf-sheet-search">
          <ServiceIcon name="search" size={19} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            placeholder={tt("tfood.sheetSearchPlaceholder")}
            aria-label={tt("tfood.sheetSearchLabel")}
            autoComplete="off"
          />
        </label>
        {query.trim().length > 0 && query.trim().length < 3 && (
          <p className="tf-sheet-hint">{tt("tfood.sheetSearchHint")}</p>
        )}
        {searchState === "loading" && (
          <p className="tf-sheet-hint" role="status">{tt("tfood.sheetSearching")}</p>
        )}
        {searchState === "done" && results.length === 0 && (
          <p className="tf-sheet-hint" role="status">{tt("tfood.sheetNoResults")}</p>
        )}
        {results.length > 0 && (
          <ul className="tf-sheet-list">
            {results.map((result) => (
              <li key={`${result.lat},${result.lon},${result.label}`}>
                <button
                  type="button"
                  className="tf-sheet-row"
                  onClick={() =>
                    onSelect({ label: result.short || result.label, lat: result.lat, lng: result.lon })
                  }
                >
                  <span className="tf-sheet-row-icon"><ServiceIcon name="pin" size={19} /></span>
                  <span className="tf-sheet-row-main">
                    <strong>{result.short || result.label}</strong>
                    <small>{result.label}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <button
          type="button"
          className="tf-sheet-row tf-sheet-gps"
          onClick={handleGps}
          disabled={gpsState === "busy"}
        >
          <span className="tf-sheet-row-icon"><ServiceIcon name="target" size={19} /></span>
          <span className="tf-sheet-row-main">
            <strong>{gpsState === "busy" ? tt("tfood.sheetGpsBusy") : tt("tfood.sheetGps")}</strong>
            <small>{tt("tfood.sheetGpsDesc")}</small>
          </span>
          <ServiceIcon name="chevron" size={18} />
        </button>
        {gpsState === "denied" && (
          <p className="tf-sheet-hint" role="alert">{tt("tfood.sheetGpsDenied")}</p>
        )}
        {gpsState === "error" && (
          <p className="tf-sheet-hint" role="alert">{tt("tfood.sheetGpsError")}</p>
        )}

        <h3 className="tf-sheet-subtitle">{tt("tfood.sheetSaved")}</h3>
        {savedWithCoords.length === 0 ? (
          <p className="tf-sheet-hint">
            {tt("tfood.sheetSavedEmpty")}{" "}
            <Link href="/dashboard/alamat">{tt("tfood.sheetSavedManage")}</Link>
          </p>
        ) : (
          <ul className="tf-sheet-list">
            {savedWithCoords.map((place) => (
              <li key={place.id}>
                <button
                  type="button"
                  className="tf-sheet-row"
                  onClick={() =>
                    onSelect({
                      label: place.name ? `${place.name} — ${place.address}` : place.address,
                      lat: place.latNum,
                      lng: place.lngNum,
                    })
                  }
                >
                  <span className="tf-sheet-row-icon"><ServiceIcon name="bookmark" size={19} /></span>
                  <span className="tf-sheet-row-main">
                    <strong>{place.name || place.address}</strong>
                    <small>{place.address}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
