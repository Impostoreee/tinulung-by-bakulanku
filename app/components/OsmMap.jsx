"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM } from "../lib/osm";
import { useLanguage } from "./LanguageProvider";

// Peta Leaflet + tile OpenStreetMap. Leaflet dimuat dari CDN saat runtime
// (tanpa npm install), sekali saja, lalu dipakai ulang oleh semua peta.
// Atribusi "© OpenStreetMap contributors" wajib tampil (sudah di tile layer).
// Marker memakai divIcon (titik warna) supaya tidak bergantung pada
// gambar marker bawaan Leaflet yang bisa gagal dimuat dari CDN.
//
// Selama Leaflet/tile belum tampil, tampilkan overlay "Memuat peta…"
// supaya tidak ada kotak biru kosong yang terlihat rusak; bila gagal,
// tampilkan pesan ramah + tombol muat ulang.
const LEAFLET_CSS = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_JS = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";

function loadLeaflet() {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.L) return Promise.resolve(window.L);
  if (window.__tinulungLeaflet) return window.__tinulungLeaflet;
  window.__tinulungLeaflet = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = LEAFLET_CSS;
      document.head.appendChild(link);
    }
    const script = document.createElement("script");
    script.src = LEAFLET_JS;
    script.onload = () => (window.L ? resolve(window.L) : reject(new Error("Leaflet gagal dimuat")));
    script.onerror = () => reject(new Error("Leaflet gagal dimuat"));
    document.head.appendChild(script);
  });
  return window.__tinulungLeaflet;
}

function dotIcon(L, color, label) {
  return L.divIcon({
    className: "osm-dot-marker",
    html: `<span title="${label}" style="display:block;width:18px;height:18px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.4)"></span>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

// Props: pickup / dest = { lat, lon, label } | null, route = [[lat, lon]] | null
// dark = pakai tile gelap (CARTO, tetap data OpenStreetMap)
// pickMode = "pickup" | "dest" | null — bila aktif, ketukan di peta
// memanggil onMapClick({ lat, lng }) untuk memilih titik dari peta.
export default function OsmMap({ pickup, dest, route, height = 340, dark = false, pickMode = null, onMapClick }) {
  const { t } = useLanguage();
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const tileRef = useRef(null);
  const clickRef = useRef(null);
  clickRef.current = onMapClick;
  const pickRef = useRef(null);
  pickRef.current = pickMode;
  const [status, setStatus] = useState("loading"); // loading | ready | failed
  const [mapReady, setMapReady] = useState(false);

  function tileLayerFor(L, isDark) {
    return isDark
      ? L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/">CARTO</a>',
        })
      : L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        });
  }

  useEffect(() => {
    let cancelled = false;
    loadLeaflet()
      .then((L) => {
        if (cancelled || !elRef.current || mapRef.current) return;
        const map = L.map(elRef.current, { scrollWheelZoom: false }).setView(
          [MADIUN_CENTER.lat, MADIUN_CENTER.lon],
          MADIUN_ZOOM
        );
        tileRef.current = tileLayerFor(L, dark);
        tileRef.current.addTo(map);
        layerRef.current = L.layerGroup().addTo(map);
        map.on("click", (e) => {
          if (clickRef.current && pickRef.current) clickRef.current(e.latlng);
        });
        mapRef.current = map;
        setStatus("ready");
        setMapReady(true);
      })
      .catch(() => {
        if (!cancelled) setStatus("failed");
      });
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
        tileRef.current = null;
      }
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ganti tile terang/gelap tanpa membuat ulang peta.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || typeof window === "undefined" || !window.L) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    tileRef.current = tileLayerFor(window.L, dark);
    tileRef.current.addTo(map);
  }, [dark]);

  // Gambar marker + rute, lalu pindah/zoom peta ke titik/rute.
  // Bergantung pada mapReady: bila titik dipilih SEBELUM peta selesai
  // dibuat (Leaflet masih dimuat), efek ini jalan lagi setelah peta siap
  // — sebelumnya peta diam di Madiun karena efek hanya jalan sekali
  // saat peta belum ada.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!mapReady || !map || !layer || typeof window === "undefined" || !window.L) return;
    const L = window.L;
    layer.clearLayers();
    const bounds = [];
    if (pickup) {
      L.marker([pickup.lat, pickup.lon], { icon: dotIcon(L, "#274ba7", t("dash.map.pickupLabel")) }).addTo(layer);
      bounds.push([pickup.lat, pickup.lon]);
    }
    if (dest) {
      L.marker([dest.lat, dest.lon], { icon: dotIcon(L, "#e11d48", t("dash.map.destLabel")) }).addTo(layer);
      bounds.push([dest.lat, dest.lon]);
    }
    if (route && route.length > 1) {
      // Casing putih di bawah garis biru supaya garis rute BIRU terbaca
      // jelas di atas jalan oranye pada tile OSM (pernah dikira oranye).
      L.polyline(route, { color: "#ffffff", weight: 9, opacity: 0.95 }).addTo(layer);
      L.polyline(route, { color: "#1b9bff", weight: 6, opacity: 0.95 }).addTo(layer);
      route.forEach((p) => bounds.push(p));
    }
    if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [40, 40] });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    }
  }, [pickup, dest, route, mapReady]);

  return (
    <div className="osm-map-wrap" style={{ height }}>
      <div ref={elRef} className="osm-map" style={{ height: "100%" }} />
      {status === "loading" && (
        <div className="osm-loading">
          <span className="osm-spinner" aria-hidden="true" />
          {t("dash.map.loading")}
        </div>
      )}
      {status === "failed" && (
        <div className="osm-failed">
          <p>{t("dash.map.failed")}</p>
          <button type="button" onClick={() => window.location.reload()}>
            {t("dash.map.reload")}
          </button>
        </div>
      )}
    </div>
  );
}
