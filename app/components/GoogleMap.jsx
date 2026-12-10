"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM, loadGoogleMaps, isMapsConfigured, GOOGLE_MAP_DARK_STYLE } from "../lib/gmaps";
import { useLanguage } from "./LanguageProvider";

// Peta Google Maps (Maps JavaScript API, dimuat dari Google saat
// runtime, sekali saja, lalu dipakai ulang oleh semua peta).
// Identitas tetap biru Tinulung (#274BA7 → #1B9BFF): marker jemput
// biru, garis rute biru, tombol UI tetap biru — bukan hijau Gojek
// atau hitam Uber.
// Marker memakai ikon SVG (data URI) supaya tidak bergantung pada
// gambar marker bawaan yang bisa gagal dimuat.
//
// Selama peta belum tampil, tampilkan overlay "Memuat peta…"
// supaya tidak ada kotak biru kosong yang terlihat rusak; bila
// gagal, tampilkan pesan ramah + tombol muat ulang. Bila API key
// belum dikonfigurasi (env NEXT_PUBLIC_GOOGLE_MAPS_API_KEY kosong),
// tampilkan pesan "Peta belum dikonfigurasi" — halaman TIDAK blank
// dan TIDAK crash; alamat tetap bisa diketik manual di kolom.

function dotIconUrl(color) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">` +
    `<circle cx="9" cy="9" r="7" fill="${color}" stroke="#fff" stroke-width="3"/></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

// Props: pickup / dest = { lat, lon, label } | null, route = [[lat, lon]] | null
// dark = pakai gaya peta gelap (styled map, tanpa Map ID)
// pickMode = "pickup" | "dest" | null — bila aktif, ketukan di peta
// memanggil onMapClick({ lat, lng }) untuk memilih titik dari peta.
export default function GoogleMap({ pickup, dest, route, height = 340, dark = false, pickMode = null, onMapClick }) {
  const { t } = useLanguage();
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const linesRef = useRef([]);
  const clickRef = useRef(null);
  clickRef.current = onMapClick;
  const pickRef = useRef(null);
  pickRef.current = pickMode;
  const [status, setStatus] = useState("loading"); // loading | ready | failed | not-configured
  const [mapReady, setMapReady] = useState(false);

  function clearOverlays() {
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];
    linesRef.current.forEach((l) => l.setMap(null));
    linesRef.current = [];
  }

  useEffect(() => {
    let cancelled = false;
    if (!isMapsConfigured()) {
      setStatus("not-configured");
      return undefined;
    }
    loadGoogleMaps()
      .then(async (maps) => {
        if (cancelled || !elRef.current || mapRef.current) return;
        const { Map } = await maps.importLibrary("maps");
        const map = new Map(elRef.current, {
          center: { lat: MADIUN_CENTER.lat, lng: MADIUN_CENTER.lon },
          zoom: MADIUN_ZOOM,
          disableDefaultUI: true,
          zoomControl: true,
          zoomControlOptions: { position: maps.ControlPosition.RIGHT_CENTER },
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          gestureHandling: "cooperative",
          clickableIcons: false,
          styles: dark ? GOOGLE_MAP_DARK_STYLE : [],
        });
        map.addListener("click", (e) => {
          if (clickRef.current && pickRef.current && e.latLng) {
            clickRef.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
          }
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
      clearOverlays();
      const map = mapRef.current;
      if (map && typeof window !== "undefined" && window.google && window.google.maps) {
        window.google.maps.event.clearInstanceListeners(map);
      }
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ganti gaya terang/gelap tanpa membuat ulang peta.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setOptions({ styles: dark ? GOOGLE_MAP_DARK_STYLE : [] });
  }, [dark]);

  // Gambar marker + rute, lalu pindah/zoom peta ke titik/rute.
  // Bergantung pada mapReady: bila titik dipilih SEBELUM peta selesai
  // dibuat, efek ini jalan lagi setelah peta siap.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.google || !window.google.maps) return;
    const maps = window.google.maps;
    clearOverlays();
    const bounds = new maps.LatLngBounds();
    let hasPoint = false;
    function addMarker(point, color, label) {
      const marker = new maps.Marker({
        position: { lat: point.lat, lng: point.lon },
        map,
        title: label || "",
        icon: {
          url: dotIconUrl(color),
          scaledSize: new maps.Size(18, 18),
          anchor: new maps.Point(9, 9),
        },
      });
      markersRef.current.push(marker);
      bounds.extend({ lat: point.lat, lng: point.lon });
      hasPoint = true;
    }
    if (pickup) addMarker(pickup, "#274ba7", t("dash.map.pickupLabel"));
    if (dest) addMarker(dest, "#e11d48", t("dash.map.destLabel"));
    if (route && route.length > 1) {
      const path = route.map(([lat, lon]) => ({ lat, lng: lon }));
      // Casing putih di bawah garis biru supaya garis rute BIRU terbaca
      // jelas di atas jalan (pola yang sama seperti peta OSM dulu).
      const casing = new maps.Polyline({ path, strokeColor: "#ffffff", strokeWeight: 9, strokeOpacity: 0.95, map });
      const line = new maps.Polyline({ path, strokeColor: "#1b9bff", strokeWeight: 6, strokeOpacity: 0.95, map });
      linesRef.current.push(casing, line);
      path.forEach((p) => bounds.extend(p));
      hasPoint = true;
    }
    if (!hasPoint) return;
    if (pickup && dest) {
      map.fitBounds(bounds, 40);
    } else if (route && route.length > 1) {
      map.fitBounds(bounds, 40);
    } else if (pickup) {
      map.setCenter({ lat: pickup.lat, lng: pickup.lon });
      map.setZoom(14);
    } else if (dest) {
      map.setCenter({ lat: dest.lat, lng: dest.lon });
      map.setZoom(14);
    }
  }, [pickup, dest, route, mapReady]);

  function retry() {
    setStatus("loading");
    window.location.reload();
  }

  return (
    <div className="gmap-wrap" style={{ height }}>
      <div ref={elRef} className="gmap" style={{ height: "100%" }} />
      {status === "loading" && (
        <div className="gmap-loading">
          <span className="gmap-spinner" aria-hidden="true" />
          {t("dash.map.loading")}
        </div>
      )}
      {status === "failed" && (
        <div className="gmap-failed">
          <p>{t("dash.map.failed")}</p>
          <button type="button" onClick={retry}>
            {t("dash.map.reload")}
          </button>
        </div>
      )}
      {status === "not-configured" && (
        <div className="gmap-failed">
          <p>{t("dash.map.notConfigured")}</p>
          <button type="button" onClick={retry}>
            {t("dash.map.reload")}
          </button>
        </div>
      )}
    </div>
  );
}
