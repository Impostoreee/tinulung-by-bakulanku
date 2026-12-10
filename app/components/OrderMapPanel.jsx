"use client";
import { useState } from "react";
import GoogleMap from "./GoogleMap";
import ServiceIcon from "./ServiceIcon";
import { reverseGeocode } from "../lib/gmaps";
import { getRecentDestinations } from "../lib/dashboard";
import { useLanguage } from "./LanguageProvider";

// Panel peta ala dashboard Nujek: peta Google Maps full-width di atas,
// dengan tombol Riwayat perjalanan dan ganti mode terang/gelap di
// sudut peta. Dipakai bersama oleh QuickOrder (Beranda / Pesan Cepat)
// dan DashboardOrderForm (/dashboard/pesan) supaya polanya sama.
//
// Props:
// - pickupPlace / destPlace / route: seperti GoogleMap
// - pickMode: "pickup" | "dest" | null — bila aktif, ketukan di peta
//   memilih titik itu (geocoding balik Google Maps).
// - onPickMode(mode): ganti mode pilih-dari-peta.
// - onPlacePicked(which, place): place = { label, short, lat, lon }.
// - onTextPicked(which, text): untuk riwayat lama tanpa koordinat —
//   hanya isi teks alamat, titiknya dipilih dari saran.
// - routePill: teks pill jarak & waktu, mis. "5,6 km ~8 menit" (null = sembunyikan).
// - showTools: tampilkan tombol "Riwayat" / "Gelap" di sudut peta
//   (default true — dipakai DashboardOrderForm; wizard langkah 4
//   menyembunyikannya supaya peta bersih seperti layar Uber).
export default function OrderMapPanel({
  pickupPlace,
  destPlace,
  route,
  pickMode,
  onPickMode,
  onPlacePicked,
  onTextPicked,
  routePill,
  height = 380,
  showTools = true,
}) {
  const { t } = useLanguage();
  const [dark, setDark] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const history = getRecentDestinations();

  async function handleMapClick(latlng) {
    if (!pickMode) return;
    const which = pickMode;
    onPickMode(null);
    const place = await reverseGeocode(latlng.lat, latlng.lng);
    onPlacePicked(
      which,
      place || {
        label: `${t("dash.mappanel.mapPoint")} (${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)})`,
        short: t("dash.mappanel.mapPoint"),
        lat: latlng.lat,
        lon: latlng.lng,
      }
    );
  }

  return (
    <div className="order-map">
      <GoogleMap
        pickup={pickupPlace}
        dest={destPlace}
        route={route}
        height={height}
        dark={dark}
        pickMode={pickMode}
        onMapClick={handleMapClick}
      />
      {showTools && (
        <div className="map-tools">
          <button
            type="button"
            className="map-tool-btn"
            onClick={() => setShowHistory((v) => !v)}
            title={t("dash.mappanel.historyTitle")}
          >
            <ServiceIcon name="history" size={16} /> {t("dash.mappanel.historyBtn")}
          </button>
          <button
            type="button"
            className="map-tool-btn"
            onClick={() => setDark((v) => !v)}
            title={t("dash.mappanel.darkTitle")}
          >
            <ServiceIcon name={dark ? "sun" : "moon"} size={16} /> {dark ? t("dash.mappanel.light") : t("dash.mappanel.dark")}
          </button>
        </div>
      )}
      {pickMode && (
        <div className="pick-hint">
          {t("dash.mappanel.pickHint").replace("{which}", pickMode === "pickup" ? t("dash.mappanel.pickup") : t("dash.mappanel.dest"))}
          <button type="button" onClick={() => onPickMode(null)}>{t("dash.common.cancel")}</button>
        </div>
      )}
      {routePill && <div className="route-pill">{routePill}</div>}
      {showHistory && (
        <div className="history-list">
          <p><strong>{t("dash.mappanel.historyTitle")}</strong></p>
          {history.length === 0 ? (
            <p>{t("dash.mappanel.historyEmpty")}</p>
          ) : (
            history.map((h) => (
              <button
                key={h.label}
                type="button"
                onClick={() => {
                  setShowHistory(false);
                  if (h.lat != null && h.lon != null) {
                    onPlacePicked("dest", { label: h.label, short: h.label, lat: h.lat, lon: h.lon });
                  } else {
                    onTextPicked("dest", h.label);
                  }
                }}
              >
                <span className="inline-icon"><ServiceIcon name="pin" size={16} /></span>{h.label}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
