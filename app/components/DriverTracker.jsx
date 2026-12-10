"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM } from "../lib/osm";
import { apiFetch, TRACK_POLL_MS, customerHeaders } from "../lib/tinulung-api";
import { useTinulungRealtime } from "../lib/tinulung-realtime-client";
import FreshnessBadge from "./FreshnessBadge";

// Live tracking driver di halaman detail trip aktif: peta OpenStreetMap
// (Leaflet, pola yang sama seperti OsmMap) + rute jemput→tujuan +
// lencana kesegaran GPS + animasi pergerakan pin saat posisi berubah
// (interpolasi halus antar update).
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
    html: `<span title="${label}" style="display:block;width:20px;height:20px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.45)"></span>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

// Ikon pin driver: lingkaran hijau + panah arah SVG yang berputar
// mengikuti bearing (sudut arah 0–359,9 derajat, 0 = utara) — pola
// Kemana: Position.angle. Bila bearing belum ada, tampil titik polos.
// Panah memakai SVG (bukan karakter/emoji) sesuai disiplin ikon UI.
function driverIcon(L, bearing) {
  const hasBearing = Number.isFinite(bearing);
  const arrow = hasBearing
    ? `<span aria-hidden="true" style="display:block;transform:rotate(${bearing}deg);line-height:0"><svg width="13" height="13" viewBox="0 0 14 14" focusable="false"><polygon points="7,1 13,12 1,12" fill="#fff" /></svg></span>`
    : "";
  return L.divIcon({
    className: "osm-driver-marker",
    html: `<span title="Posisi driver" style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:#16a34a;border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.45)">${arrow}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

// Posisi driver diambil dari detail order:
// d.driver_location = { lat, lng, updated_at, freshness, gps_age_seconds }.
export default function DriverTracker({ orderId, pickup = null, dest = null, route = null, height = 300 }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const driverLayerRef = useRef(null);
  const markerRef = useRef(null);
  const animRef = useRef(null);
  const posRef = useRef(null);
  const [status, setStatus] = useState("loading"); // loading | ready | failed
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
        driverLayerRef.current = L.layerGroup().addTo(map);
        mapRef.current = map;
        setStatus("ready");
        setMapReady(true);
      })
      .catch(() => { if (!cancelled) setStatus("failed"); });
    return () => {
      cancelled = true;
      if (animRef.current) cancelAnimationFrame(animRef.current);
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; layerRef.current = null; driverLayerRef.current = null; markerRef.current = null; }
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

  // Marker jemput/tujuan/rute (statis) — layer sendiri supaya tidak
  // menghapus pin driver saat digambar ulang.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!mapReady || !map || !layer || typeof window === "undefined" || !window.L) return;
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
      route.forEach((p) => bounds.push(p));
    }
    if (posRef.current) bounds.push([posRef.current.lat, posRef.current.lon]);
    if (bounds.length >= 2) map.fitBounds(bounds, { padding: [40, 40] });
    else if (bounds.length === 1) map.setView(bounds[0], 14);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickup, dest, route, mapReady]);

  // Pin driver: dibuat sekali di layer sendiri, lalu dianimasikan
  // (interpolasi halus ~1 detik) setiap kali posisi berubah. Ikon
  // diperbarui tiap update supaya panah arah mengikuti bearing terbaru.
  useEffect(() => {
    const map = mapRef.current;
    const layer = driverLayerRef.current;
    if (!mapReady || !map || !layer || typeof window === "undefined" || !window.L) return;
    if (!driverPos) return;
    const L = window.L;
    const to = { lat: driverPos.lat, lon: driverPos.lon };
    if (!markerRef.current) {
      markerRef.current = L.marker([to.lat, to.lon], { icon: driverIcon(L, driverPos.bearing) }).addTo(layer);
      posRef.current = to;
      map.panTo([to.lat, to.lon]);
      return;
    }
    markerRef.current.setIcon(driverIcon(L, driverPos.bearing));
    const from = posRef.current || to;
    const start = performance.now();
    const duration = 1000;
    if (animRef.current) cancelAnimationFrame(animRef.current);
    function step(now) {
      const t = Math.min(1, (now - start) / duration);
      const lat = from.lat + (to.lat - from.lat) * t;
      const lon = from.lon + (to.lon - from.lon) * t;
      markerRef.current.setLatLng([lat, lon]);
      if (t < 1) animRef.current = requestAnimationFrame(step);
      else posRef.current = to;
    }
    animRef.current = requestAnimationFrame(step);
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current); };
  }, [driverPos, mapReady]);

  return (
    <div className="tracker-box">
      <div className="tracker-head">
        <h3 style={{ margin: 0 }}>Posisi driver</h3>
        {driverPos ? (
          <>
            <FreshnessBadge updatedAt={driverPos.updated_at} />
            <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>
              {connected ? "Live" : transport === "polling" ? "Diperbarui berkala" : "Menghubungkan…"}
            </span>
          </>
        ) : driverAssigned ? (
          <span className="badge" style={{ background: "#e8f7ee", color: "#0a7d3b" }}>Driver sudah ditugaskan</span>
        ) : (
          <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>Menunggu driver…</span>
        )}
      </div>
      <div className="osm-map-wrap" style={{ height, marginTop: "0.75rem" }}>
        <div ref={elRef} className="osm-map" style={{ height: "100%" }} />
        {status === "loading" && (
          <div className="osm-loading"><span className="osm-spinner" aria-hidden="true" />Memuat peta…</div>
        )}
        {status === "failed" && (
          <div className="osm-failed">
            <p>Peta belum bisa dimuat — cek koneksimu, lalu coba lagi.</p>
            <button type="button" onClick={() => window.location.reload()}>Muat ulang peta</button>
          </div>
        )}
      </div>
      {!driverPos && !apiDown && !driverAssigned && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>Driver belum ditemukan. Peta akan menampilkan posisi driver begitu ia menerima pesananmu.</p>
      )}
      {!driverPos && !apiDown && driverAssigned && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>Driver sudah ditugaskan dan sedang menuju titik jemput. Menunggu lokasi pertama dari driver — pin akan muncul di peta begitu driver membagikan lokasinya.</p>
      )}
      {driverPos && !apiDown && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>
          {connected
            ? "Posisi driver diperbarui langsung."
            : "Posisi driver diperbarui berkala — realtime belum aktif, jadi pembaruan bisa terlambat beberapa detik."}
        </p>
      )}
      {apiDown && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>Pelacakan langsung belum tersambung — layanan lokasi driver belum aktif.</p>
      )}
    </div>
  );
}
