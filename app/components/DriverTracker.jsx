"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM, loadTomTomMap, isTomTomConfigured, tomtomMapStyle } from "../lib/tomtom";
import { apiFetch, TRACK_POLL_MS, customerHeaders } from "../lib/tinulung-api";
import { useTinulungRealtime } from "../lib/tinulung-realtime-client";
import FreshnessBadge from "./FreshnessBadge";
import { useLanguage } from "./LanguageProvider";

// Live tracking driver di halaman detail trip aktif: peta TomTom
// (MapLibre + tile TomTom, pola yang sama seperti TomTomMap) + rute
// jemput→tujuan + lencana kesegaran GPS + animasi pergerakan pin
// saat posisi berubah (interpolasi halus antar update).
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
// Tanpa API key TomTom, peta menampilkan pesan "belum dikonfigurasi"
// (bukan blank/crash); pelacakan teks (lencana kesegaran, status)
// tetap jalan.

function dotElement(color, label) {
  const el = document.createElement("div");
  el.className = "tt-dot-marker";
  el.innerHTML = `<span title="${label}" style="display:block;width:20px;height:20px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.45)"></span>`;
  return el;
}

// Ikon pin driver: lingkaran hijau + panah arah SVG yang berputar
// mengikuti bearing (sudut arah 0–359,9 derajat, 0 = utara) — pola
// Kemana: Position.angle. Bila bearing belum ada, tampil titik polos.
// Panah memakai SVG (bukan karakter/emoji) sesuai disiplin ikon UI.
function driverElement(bearing, label) {
  const el = document.createElement("div");
  el.className = "tt-driver-marker";
  el.innerHTML = driverInnerHtml(bearing, label);
  return el;
}

function driverInnerHtml(bearing, label) {
  const hasBearing = Number.isFinite(bearing);
  const arrow = hasBearing
    ? `<span aria-hidden="true" style="display:block;transform:rotate(${bearing}deg);line-height:0"><svg width="13" height="13" viewBox="0 0 14 14" focusable="false"><polygon points="7,1 13,12 1,12" fill="#fff" /></svg></span>`
    : "";
  return `<span title="${label || "Posisi driver"}" style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:#16a34a;border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.45)">${arrow}</span>`;
}

// Posisi driver diambil dari detail order:
// d.driver_location = { lat, lng, updated_at, freshness, gps_age_seconds }.
export default function DriverTracker({ orderId, pickup = null, dest = null, route = null, height = 300 }) {
  const { t } = useLanguage();
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const markerRef = useRef(null);
  const driverElRef = useRef(null);
  const animRef = useRef(null);
  const posRef = useRef(null);
  const [status, setStatus] = useState(() => (isTomTomConfigured() ? "loading" : "not-configured"));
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
      .catch(() => { if (!cancelled) setStatus("failed"); });
    return () => {
      cancelled = true;
      if (animRef.current) cancelAnimationFrame(animRef.current);
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      if (markerRef.current) { markerRef.current.remove(); markerRef.current = null; driverElRef.current = null; }
      if (map) { map.remove(); map = null; }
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

  // Marker jemput/tujuan/rute (statis).
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.maplibregl) return;
    const maplibregl = window.maplibregl;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    if (map.getLayer("tt-route")) map.removeLayer("tt-route");
    if (map.getSource("tt-route")) map.removeSource("tt-route");
    const bounds = [];
    if (pickup) {
      const m = new maplibregl.Marker({ element: dotElement("#274ba7", t("dash.tracker.pickupLabel")), anchor: "center" })
        .setLngLat([pickup.lon, pickup.lat])
        .addTo(map);
      markersRef.current.push(m);
      bounds.push([pickup.lon, pickup.lat]);
    }
    if (dest) {
      const m = new maplibregl.Marker({ element: dotElement("#e11d48", t("dash.tracker.destLabel")), anchor: "center" })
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
      map.addLayer({ id: "tt-route", type: "line", source: "tt-route", paint: { "line-color": "#1b9bff", "line-width": 5, "line-opacity": 0.9 } });
      coords.forEach((p) => bounds.push(p));
    }
    if (posRef.current) bounds.push([posRef.current.lon, posRef.current.lat]);
    if (bounds.length >= 2) {
      const lons = bounds.map((p) => p[0]);
      const lats = bounds.map((p) => p[1]);
      map.fitBounds(
        [
          [Math.min(...lons), Math.min(...lats)],
          [Math.max(...lons), Math.max(...lats)],
        ],
        { padding: 40 }
      );
    } else if (bounds.length === 1) {
      map.setCenter(bounds[0]);
      map.setZoom(14);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickup, dest, route, mapReady]);

  // Pin driver: dibuat sekali, lalu dianimasikan (interpolasi halus
  // ~1 detik) setiap kali posisi berubah. Ikon diperbarui tiap update
  // supaya panah arah mengikuti bearing terbaru.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof window === "undefined" || !window.maplibregl) return;
    if (!driverPos) return;
    const maplibregl = window.maplibregl;
    const to = { lat: driverPos.lat, lon: driverPos.lon };
    if (!markerRef.current) {
      const el = driverElement(driverPos.bearing, t("dash.tracker.driverLabel"));
      driverElRef.current = el;
      markerRef.current = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([to.lon, to.lat])
        .addTo(map);
      posRef.current = to;
      map.panTo([to.lon, to.lat]);
      return;
    }
    if (driverElRef.current) {
      driverElRef.current.innerHTML = driverInnerHtml(driverPos.bearing, t("dash.tracker.driverLabel"));
    }
    const from = posRef.current || to;
    const start = performance.now();
    const duration = 1000;
    if (animRef.current) cancelAnimationFrame(animRef.current);
    function step(now) {
      const p = Math.min(1, (now - start) / duration);
      const lat = from.lat + (to.lat - from.lat) * p;
      const lon = from.lon + (to.lon - from.lon) * p;
      markerRef.current.setLngLat([lon, lat]);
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
      <div className="tt-map-wrap" style={{ height, marginTop: "0.75rem" }}>
        <div ref={elRef} className="tt-map" style={{ height: "100%" }} />
        {status === "loading" && (
          <div className="tt-loading"><span className="tt-spinner" aria-hidden="true" />{t("dash.tracker.loadingMap")}</div>
        )}
        {status === "failed" && (
          <div className="tt-failed">
            <p>{t("dash.tracker.mapFailed")}</p>
            <button type="button" onClick={() => window.location.reload()}>{t("dash.tracker.reloadMap")}</button>
          </div>
        )}
        {status === "not-configured" && (
          <div className="tt-failed">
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
