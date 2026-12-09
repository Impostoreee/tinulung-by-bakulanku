"use client";
import { useEffect, useRef } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM } from "../lib/osm";

// Peta Leaflet + tile OpenStreetMap. Leaflet dimuat dari CDN saat runtime
// (tanpa npm install), sekali saja, lalu dipakai ulang oleh semua peta.
// Atribusi "© OpenStreetMap contributors" wajib tampil (sudah di tile layer).
// Marker memakai divIcon (titik warna) supaya tidak bergantung pada
// gambar marker bawaan Leaflet yang bisa gagal dimuat dari CDN.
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
export default function OsmMap({ pickup, dest, route, height = 340 }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    loadLeaflet()
      .then((L) => {
        if (cancelled || !elRef.current || mapRef.current) return;
        const map = L.map(elRef.current, { scrollWheelZoom: false }).setView(
          [MADIUN_CENTER.lat, MADIUN_CENTER.lon],
          MADIUN_ZOOM
        );
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map);
        layerRef.current = L.layerGroup().addTo(map);
        mapRef.current = map;
      })
      .catch(() => {
        if (elRef.current) {
          elRef.current.innerHTML =
            '<p style="padding:1rem;font-size:.9rem">Peta belum bisa dimuat — cek koneksimu, lalu muat ulang halaman ini.</p>';
        }
      });
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer || typeof window === "undefined" || !window.L) return;
    const L = window.L;
    layer.clearLayers();
    const bounds = [];
    if (pickup) {
      L.marker([pickup.lat, pickup.lon], { icon: dotIcon(L, "#274ba7", "Titik jemput") }).addTo(layer);
      bounds.push([pickup.lat, pickup.lon]);
    }
    if (dest) {
      L.marker([dest.lat, dest.lon], { icon: dotIcon(L, "#e11d48", "Tujuan") }).addTo(layer);
      bounds.push([dest.lat, dest.lon]);
    }
    if (route && route.length > 1) {
      L.polyline(route, { color: "#1b9bff", weight: 5, opacity: 0.9 }).addTo(layer);
    }
    if (bounds.length === 2) {
      map.fitBounds(bounds, { padding: [40, 40] });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    }
  }, [pickup, dest, route]);

  return <div ref={elRef} className="osm-map" style={{ height }} />;
}
