"use client";
import { useState } from "react";
import OsmMap from "./OsmMap";
import ServiceIcon from "./ServiceIcon";
import { reverseGeocode } from "../lib/osm";
import { getRecentDestinations } from "../lib/dashboard";

// Panel peta ala dashboard Nujek: peta OpenStreetMap full-width di atas,
// dengan tombol Riwayat perjalanan dan ganti mode terang/gelap di
// sudut peta. Dipakai bersama oleh QuickOrder (Beranda / Pesan Cepat)
// dan DashboardOrderForm (/dashboard/pesan) supaya polanya sama.
//
// Props:
// - pickupPlace / destPlace / route: seperti OsmMap
// - pickMode: "pickup" | "dest" | null — bila aktif, ketukan di peta
//   memilih titik itu (geocoding balik Nominatim).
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
        label: `Titik di peta (${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)})`,
        short: "Titik di peta",
        lat: latlng.lat,
        lon: latlng.lng,
      }
    );
  }

  return (
    <div className="order-map">
      <OsmMap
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
            title="Riwayat perjalanan"
          >
            <ServiceIcon name="history" size={16} /> Riwayat
          </button>
          <button
            type="button"
            className="map-tool-btn"
            onClick={() => setDark((v) => !v)}
            title="Ganti mode terang/gelap peta"
          >
            <ServiceIcon name={dark ? "sun" : "moon"} size={16} /> {dark ? "Terang" : "Gelap"}
          </button>
        </div>
      )}
      {pickMode && (
        <div className="pick-hint">
          Ketuk peta untuk memilih titik {pickMode === "pickup" ? "jemput" : "tujuan"}
          <button type="button" onClick={() => onPickMode(null)}>Batal</button>
        </div>
      )}
      {routePill && <div className="route-pill">{routePill}</div>}
      {showHistory && (
        <div className="history-list">
          <p><strong>Riwayat perjalanan</strong></p>
          {history.length === 0 ? (
            <p>Belum ada perjalanan — pesananmu yang sudah selesai akan muncul di sini.</p>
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
