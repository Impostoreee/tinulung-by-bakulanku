"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM, loadTomTomMap, isTomTomConfigured, tomtomMapStyle } from "../lib/tomtom";
import { useLanguage } from "./LanguageProvider";

// Peta TomTom: tile raster TomTom dirender MapLibre GL JS (CDN saat
// runtime, tanpa npm install), sekali saja, lalu dipakai ulang oleh
// semua peta. Atribusi "© TomTom" sudah di style tile.
// Marker memakai elemen div sendiri supaya tidak bergantung pada
// gambar marker bawaan yang bisa gagal dimuat dari CDN.
//
// Tanpa API key (NEXT_PUBLIC_TOMTOM_API_KEY belum diset), tampilkan
// pesan "Peta TomTom belum dikonfigurasi" — bukan kotak kosong dan
// bukan crash. Selama MapLibre/tile belum tampil, tampilkan overlay
// "Memuat peta…" supaya tidak ada kotak biru kosong yang terlihat
// rusak; bila gagal, tampilkan pesan ramah + tombol muat ulang.

function dotElement(color, label) {
  const el = document.createElement("div");
  el.className = "tt-dot-marker";
  el.innerHTML = `<span title="${label}" style="display:block;width:18px;height:18px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.4)"></span>`;
  return el;
}

// Props: pickup / dest = { lat, lon, label } | null, route = [[lat, lon]] | null
// dark = pakai tile gelap (TomTom night)
// pickMode = "pickup" | "dest" | null — bila aktif, ketukan di peta
// memanggil onMapClick({ lat, lng }) untuk memilih titik dari peta.
export default function TomTomMap({ pickup, dest, route, height = 340, dark = false, pickMode = null, onMapClick, fitPadding = 40 }) {
  const { t } = useLanguage();
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const clickRef = useRef(null);
  clickRef.current = onMapClick;
  const pickRef = useRef(null);
  pickRef.current = pickMode;
  const [status, setStatus] = useState(() => (isTomTomConfigured() ? "loading" : "not-configured"));
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    if (!isTomTomConfigured()) {
      setStatus("not-configured");
      return undefined;
    }
    let cancelled = false;
    let map = null;
    loadTomTomMap()
      .then((maplibregl) => {
        if (cancelled || !elRef.current || mapRef.current) return;
        map = new maplibregl.Map({
          container: elRef.current,
          style: tomtomMapStyle(),
          center: [MADIUN_CENTER.lon, MADIUN_CENTER.lat],
          zoom: MADIUN_ZOOM,
          cooperativeGestures: true,
        });
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
        map.on("click", (e) => {
          if (clickRef.current && pickRef.current) {
            clickRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
          }
        });
        map.on("load", () => {
          if (cancelled) return;
          setStatus("ready");
          setMapReady(true);
        });
        map.on("error", () => {
          if (!cancelled) setStatus("failed");
        });
        mapRef.current = map;
      })
      .catch(() => {
        if (!cancelled) setStatus("failed");
      });
    return () => {
      cancelled = true;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      if (map) {
        map.remove();
        map = null;
      }
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ganti tile terang/gelap tanpa membuat ulang peta.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (map.getLayer("tt-day")) map.setLayoutProperty("tt-day", "visibility", dark ? "none" : "visible");
    if (map.getLayer("tt-night")) map.setLayoutProperty("tt-night", "visibility", dark ? "visible" : "none");
  }, [dark, mapReady]);

  // Gambar marker + rute, lalu pindah/zoom peta ke titik/rute.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.maplibregl) return;
    const maplibregl = window.maplibregl;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    if (map.getLayer("tt-route-blue")) map.removeLayer("tt-route-blue");
    if (map.getLayer("tt-route-casing")) map.removeLayer("tt-route-casing");
    if (map.getSource("tt-route")) map.removeSource("tt-route");
    const bounds = [];
    if (pickup) {
      const m = new maplibregl.Marker({ element: dotElement("#274ba7", t("dash.map.pickupLabel")), anchor: "center" })
        .setLngLat([pickup.lon, pickup.lat])
        .addTo(map);
      markersRef.current.push(m);
      bounds.push([pickup.lon, pickup.lat]);
    }
    if (dest) {
      const m = new maplibregl.Marker({ element: dotElement("#e11d48", t("dash.map.destLabel")), anchor: "center" })
        .setLngLat([dest.lon, dest.lat])
        .addTo(map);
      markersRef.current.push(m);
      bounds.push([dest.lon, dest.lat]);
    }
    if (route && route.length > 1) {
      const coords = route.map(([lat, lon]) => [lon, lat]);
      map.addSource("tt-route", {
        type: "geojson",
        data: { type: "Feature", geometry: { type: "LineString", coordinates: coords } },
      });
      // Casing putih di bawah garis biru supaya garis rute BIRU terbaca
      // jelas di atas jalan.
      map.addLayer({ id: "tt-route-casing", type: "line", source: "tt-route", paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.95 } });
      map.addLayer({ id: "tt-route-blue", type: "line", source: "tt-route", paint: { "line-color": "#1b9bff", "line-width": 6, "line-opacity": 0.95 } });
      coords.forEach((p) => bounds.push(p));
    }
    if (bounds.length >= 2) {
      const lons = bounds.map((p) => p[0]);
      const lats = bounds.map((p) => p[1]);
      map.fitBounds(
        [
          [Math.min(...lons), Math.min(...lats)],
          [Math.max(...lons), Math.max(...lats)],
        ],
        // fitPadding bisa objek {top, bottom, left, right}: langkah 4
        // wizard memberi ruang lebih di atas (kartu alamat) dan bawah
        // (sheet) serta kanan (kontrol zoom), supaya rute dan pin
        // tidak tersembunyi di balik panel. Default 40 di semua sisi.
        { padding: fitPadding }
      );
    } else if (bounds.length === 1) {
      map.setCenter(bounds[0]);
      map.setZoom(14);
    }
  }, [pickup, dest, route, mapReady]);

  return (
    <div className="tt-map-wrap" style={{ height }}>
      <div ref={elRef} className="tt-map" style={{ height: "100%" }} />
      {status === "loading" && (
        <div className="tt-loading">
          <span className="tt-spinner" aria-hidden="true" />
          {t("dash.map.loading")}
        </div>
      )}
      {status === "failed" && (
        <div className="tt-failed">
          <p>{t("dash.map.failed")}</p>
          <button type="button" onClick={() => window.location.reload()}>
            {t("dash.map.reload")}
          </button>
        </div>
      )}
      {status === "not-configured" && (
        <div className="tt-failed">
          <p>{t("dash.map.notConfigured")}</p>
        </div>
      )}
    </div>
  );
}
