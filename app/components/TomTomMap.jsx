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

// Ikon kendaraan kecil di peta pelanggan (ala Gojek, Andrea 11 Des
// 09:39 WIB): lingkaran biru Tinulung 30px berisi ikon kendaraan putih
// (jalur SVG yang sama dengan ServiceIcon: motor / mobil / truk).
// Hanya ikon — tanpa nama, plat, atau data driver lain.
const DRIVER_ICON_PATHS = {
  MOTOR:
    '<circle cx="5.5" cy="17.5" r="3"/><circle cx="18.5" cy="17.5" r="3"/><path d="M8.5 17.5h7"/><path d="M15.5 17.5 13 9h-2.5"/><path d="M10.5 9 8 17.5"/><path d="M13 9l3.5 3h2"/>',
  MOBIL:
    '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  TRUCK:
    '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
};

function driverIconElement(vehicleType) {
  const kind = vehicleType === "MOBIL" ? "MOBIL" : vehicleType === "MOTOR" ? "MOTOR" : "TRUCK";
  const el = document.createElement("div");
  el.className = "tt-driver-marker";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML =
    `<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:#274ba7;border:2px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.45)">` +
    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${DRIVER_ICON_PATHS[kind]}</svg></span>`;
  return el;
}

// Props: pickup / dest = { lat, lon, label } | null, route = [[lat, lon]] | null
// dark = pakai tile gelap (TomTom night)
// pickMode = "pickup" | "dest" | null — bila aktif, ketukan di peta
// memanggil onMapClick({ lat, lng }) untuk memilih titik dari peta.
export default function TomTomMap({ pickup, dest, route, height = 340, dark = false, pickMode = null, onMapClick, fitPadding = 40, onlineDrivers = [] }) {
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
    // Ikon driver online di sekitar titik jemput (hanya ikon, tanpa
    // nama/plat). Sengaja TIDAK masuk bounds — peta tidak ikut
    // melebar/zoom-out hanya karena ada driver di tepi radius.
    (Array.isArray(onlineDrivers) ? onlineDrivers : []).forEach((d) => {
      if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lng)) return;
      const m = new maplibregl.Marker({ element: driverIconElement(d.vehicle_type), anchor: "center" })
        .setLngLat([d.lng, d.lat])
        .addTo(map);
      markersRef.current.push(m);
    });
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
  }, [pickup, dest, route, mapReady, onlineDrivers]);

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
