"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM, loadGoogleMaps, isMapsConfigured } from "../lib/gmaps";
import { apiFetch, TRACK_POLL_MS, customerHeaders } from "../lib/tinulung-api";
import { useTinulungRealtime } from "../lib/tinulung-realtime-client";
import FreshnessBadge from "./FreshnessBadge";
import { useLanguage } from "./LanguageProvider";

// Live tracking driver di halaman detail trip aktif: peta Google Maps
// + rute jemput→tujuan + lencana kesegaran GPS + animasi pergerakan
// pin saat posisi berubah (interpolasi halus antar update).
//
// REALTIME: posisi driver diterima lewat WebSocket (Pusher, channel
// privat order — otorisasi pakai sesi backend) sebagai event
// location:update; bila WebSocket tidak tersedia, hook otomatis memakai
// polling cerdas ke /orders/[id]/events?since=. Posisi awal + posisi
// terakhir dibaca dari detail order (field driver_location).
// Posisi HANYA posisi nyata yang dikirim driver (tinulung_drivers
// last_lat/last_lng/last_location_at) — tidak ada posisi palsu /
// animasi simulasi. Bila driver belum pernah mengirim lokasi, pin
// memang belum tampil dan teksnya jujur soal itu.
//
// Bila API key Google Maps belum dikonfigurasi, peta menampilkan
// pesan ramah (bukan blank/crash); info status driver di bawah peta
// tetap tampil.

function dotIconUrl(color) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20">` +
    `<circle cx="10" cy="10" r="8" fill="${color}" stroke="#fff" stroke-width="3"/></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

// Ikon pin driver: lingkaran hijau + panah arah SVG yang berputar
// mengikuti bearing (sudut arah 0–359,9 derajat, 0 = utara). Bila
// bearing belum ada, tampil titik polos. Panah memakai SVG (bukan
// karakter/emoji) sesuai disiplin ikon UI. URL ikon dibuat ulang
// tiap bearing berubah supaya panah ikut berputar.
function driverIconUrl(bearing) {
  const arrow = Number.isFinite(bearing)
    ? `<g transform="rotate(${bearing} 13 13)"><polygon points="13,5 18,19 8,19" fill="#fff"/></g>`
    : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26">` +
    `<circle cx="13" cy="13" r="11" fill="#16a34a" stroke="#fff" stroke-width="3"/>${arrow}</svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

// Posisi driver diambil dari detail order:
// d.driver_location = { lat, lng, updated_at, freshness, gps_age_seconds }.
export default function DriverTracker({ orderId, pickup = null, dest = null, route = null, height = 300 }) {
  const { t } = useLanguage();
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const staticRef = useRef([]);
  const markerRef = useRef(null);
  const animRef = useRef(null);
  const posRef = useRef(null);
  const [status, setStatus] = useState("loading"); // loading | ready | failed | not-configured
  const [mapReady, setMapReady] = useState(false);
  const [driverPos, setDriverPos] = useState(null); // {lat, lon, bearing, updated_at}
  const [driverAssigned, setDriverAssigned] = useState(false);
  const [apiDown, setApiDown] = useState(false);

  // Posisi live lewat WebSocket (fallback: polling cerdas /events).
  const { transport, connected } = useTinulungRealtime({
    orderId,
    enabled: Boolean(orderId),
    pollIntervalMs: TRACK_POLL_MS,
    onLocation: (loc) => {
      if (!loc) return;
      setDriverPos({
        lat: loc.lat,
        lon: loc.lng,
        bearing: Number.isFinite(Number(loc.bearing)) ? Number(loc.bearing) : null,
        updated_at: loc.updated_at || null,
      });
      setDriverAssigned(true);
    },
  });

  // Peta dibuat sekali.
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
        });
        mapRef.current = map;
        setStatus("ready");
        setMapReady(true);
      })
      .catch(() => { if (!cancelled) setStatus("failed"); });
    return () => {
      cancelled = true;
      if (animRef.current) cancelAnimationFrame(animRef.current);
      staticRef.current.forEach((o) => o.setMap(null));
      staticRef.current = [];
      if (markerRef.current) { markerRef.current.setMap(null); markerRef.current = null; }
      const map = mapRef.current;
      if (map && typeof window !== "undefined" && window.google && window.google.maps) {
        window.google.maps.event.clearInstanceListeners(map);
      }
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Posisi awal + status penugasan: sekali dari detail order (update
  // berikutnya datang lewat hook realtime di atas).
  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    (async () => {
      const r = await apiFetch(`/orders/${orderId}`, { headers: customerHeaders() });
      if (cancelled) return;
      if (!r.ok) { setApiDown(true); return; }
      setApiDown(false);
      const d = r.data?.order || r.data || {};
      setDriverAssigned(Boolean(d.driver_id));
      const loc = d.driver_location || d.driverLocation || d.driver || null;
      const lat = loc && Number(loc.lat ?? loc.latitude);
      const lon = loc && Number(loc.lon ?? loc.longitude ?? loc.lng);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        const b = Number(loc.bearing);
        setDriverPos({
          lat,
          lon,
          bearing: Number.isFinite(b) ? b : null,
          updated_at: loc.updated_at || loc.updatedAt || d.updated_at || null,
        });
      }
    })();
    return () => { cancelled = true; };
  }, [orderId]);

  // Marker jemput/tujuan/rute (statis) — digambar ulang tanpa
  // menghapus pin driver.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.google || !window.google.maps) return;
    const maps = window.google.maps;
    staticRef.current.forEach((o) => o.setMap(null));
    staticRef.current = [];
    const bounds = new maps.LatLngBounds();
    let hasPoint = false;
    function addMarker(point, color, label, size) {
      const marker = new maps.Marker({
        position: { lat: point.lat, lng: point.lon },
        map,
        title: label || "",
        icon: {
          url: dotIconUrl(color),
          scaledSize: new maps.Size(size, size),
          anchor: new maps.Point(size / 2, size / 2),
        },
      });
      staticRef.current.push(marker);
      bounds.extend({ lat: point.lat, lng: point.lon });
      hasPoint = true;
    }
    if (pickup) addMarker(pickup, "#274ba7", t("dash.tracker.pickupLabel"), 20);
    if (dest) addMarker(dest, "#e11d48", t("dash.tracker.destLabel"), 20);
    if (route && route.length > 1) {
      const path = route.map(([lat, lon]) => ({ lat, lng: lon }));
      const line = new maps.Polyline({ path, strokeColor: "#1b9bff", strokeWeight: 5, strokeOpacity: 0.9, map });
      staticRef.current.push(line);
      path.forEach((p) => bounds.extend(p));
      hasPoint = true;
    }
    if (posRef.current) {
      bounds.extend({ lat: posRef.current.lat, lng: posRef.current.lon });
      hasPoint = true;
    }
    if (!hasPoint) return;
    const points = (pickup ? 1 : 0) + (dest ? 1 : 0) + (route && route.length > 1 ? 1 : 0) + (posRef.current ? 1 : 0);
    if (points >= 2 || (route && route.length > 1)) map.fitBounds(bounds, 40);
    else if (pickup) { map.setCenter({ lat: pickup.lat, lng: pickup.lon }); map.setZoom(14); }
    else if (dest) { map.setCenter({ lat: dest.lat, lng: dest.lon }); map.setZoom(14); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickup, dest, route, mapReady]);

  // Pin driver: dibuat sekali, lalu dianimasikan (interpolasi halus
  // ~1 detik) setiap kali posisi berubah. Ikon diperbarui tiap update
  // supaya panah arah mengikuti bearing terbaru.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.google || !window.google.maps) return;
    if (!driverPos) return;
    const maps = window.google.maps;
    const to = { lat: driverPos.lat, lon: driverPos.lon };
    const icon = {
      url: driverIconUrl(driverPos.bearing),
      scaledSize: new maps.Size(26, 26),
      anchor: new maps.Point(13, 13),
    };
    if (!markerRef.current) {
      markerRef.current = new maps.Marker({
        position: to,
        map,
        title: t("dash.tracker.driverLabel"),
        icon,
      });
      posRef.current = to;
      map.panTo(to);
      return;
    }
    markerRef.current.setIcon(icon);
    const from = posRef.current || to;
    const start = performance.now();
    const duration = 1000;
    if (animRef.current) cancelAnimationFrame(animRef.current);
    function step(now) {
      const p = Math.min(1, (now - start) / duration);
      const lat = from.lat + (to.lat - from.lat) * p;
      const lon = from.lon + (to.lon - from.lon) * p;
      markerRef.current.setPosition({ lat, lng: lon });
      if (p < 1) animRef.current = requestAnimationFrame(step);
      else posRef.current = to;
    }
    animRef.current = requestAnimationFrame(step);
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current); };
  }, [driverPos, mapReady]);

  return (
    <div className="tracker-box">
      <div className="tracker-head">
        <h3 style={{ margin: 0 }}>{t("dash.tracker.title")}</h3>
        {driverPos ? (
          <>
            <FreshnessBadge updatedAt={driverPos.updated_at} />
            <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>
              {connected ? t("dash.tracker.live") : transport === "polling" ? t("dash.tracker.polling") : t("dash.tracker.connecting")}
            </span>
          </>
        ) : driverAssigned ? (
          <span className="badge" style={{ background: "#e8f7ee", color: "#0a7d3b" }}>{t("dash.tracker.assigned")}</span>
        ) : (
          <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>{t("dash.tracker.waiting")}</span>
        )}
      </div>
      <div className="gmap-wrap" style={{ height, marginTop: "0.75rem" }}>
        <div ref={elRef} className="gmap" style={{ height: "100%" }} />
        {status === "loading" && (
          <div className="gmap-loading"><span className="gmap-spinner" aria-hidden="true" />{t("dash.tracker.loadingMap")}</div>
        )}
        {status === "failed" && (
          <div className="gmap-failed">
            <p>{t("dash.tracker.mapFailed")}</p>
            <button type="button" onClick={() => window.location.reload()}>{t("dash.tracker.reloadMap")}</button>
          </div>
        )}
        {status === "not-configured" && (
          <div className="gmap-failed">
            <p>{t("dash.tracker.notConfigured")}</p>
          </div>
        )}
      </div>
      {!driverPos && !apiDown && !driverAssigned && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>{t("dash.tracker.noDriver")}</p>
      )}
      {!driverPos && !apiDown && driverAssigned && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>{t("dash.tracker.waitingLoc")}</p>
      )}
      {driverPos && !apiDown && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>
          {connected
            ? t("dash.tracker.liveNote")
            : t("dash.tracker.pollNote")}
        </p>
      )}
      {apiDown && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>{t("dash.tracker.apiDown")}</p>
      )}
    </div>
  );
}
