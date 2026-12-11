"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM, loadTomTomMap, isTomTomConfigured, tomtomMapStyle } from "../lib/tomtom";
import { apiFetch, TRACK_POLL_MS, customerHeaders } from "../lib/tinulung-api";
import { useTinulungRealtime } from "../lib/tinulung-realtime-client";
import FreshnessBadge from "./FreshnessBadge";
import { useLanguage } from "./LanguageProvider";
import { useTheme } from "./ThemeProvider";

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

// Jarak lurus (haversine) untuk perkiraan waktu sampai driver —
// 30 km/jam = 500 m/menit, konstanta yang sama dengan dispatch.
function haversineM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Posisi driver diambil dari detail order:
// d.driver_location = { lat, lng, updated_at, freshness, gps_age_seconds }.
export default function DriverTracker({ orderId, pickup = null, dest = null, route = null, height = 300, pickupLabel = null, destLabel = null, orderStatus = null, onBack = null, onSos = null }) {
  const { t } = useLanguage();
  const { theme } = useTheme();
  const dark = theme === "dark";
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
        // Tanpa kontrol zoom bawaan MapLibre (Andrea 11 Des 10:29 WIB):
        // tampilan atas peta harus bersih, hanya kartu alamat.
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

  // Peta mengikuti tema global (terang/malam dari Pengaturan, 11 Des 2026):
  // ganti visibility layer tile TomTom siang/malam. Tanpa tombol di peta
  // (Andrea 11 Des 10:29 WIB minta tombol mode gelap dihapus dari layar trip).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (map.getLayer("tt-day")) map.setLayoutProperty("tt-day", "visibility", dark ? "none" : "visible");
    if (map.getLayer("tt-night")) map.setLayoutProperty("tt-night", "visibility", dark ? "visible" : "none");
  }, [dark, mapReady]);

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

  // Perkiraan waktu sampai driver (menit, dibulatkan ke atas, min 1):
  // menuju jemput saat ASSIGNED, menuju tujuan saat IN_TRIP.
  // Kecepatan asumsi 500 m/menit (30 km/jam, sama seperti dispatch).
  const etaTarget =
    orderStatus === "IN_TRIP" ? dest : orderStatus === "ASSIGNED" ? pickup : null;
  const etaMinutes =
    driverPos && etaTarget && Number.isFinite(etaTarget.lat) && Number.isFinite(etaTarget.lon)
      ? Math.max(1, Math.ceil(haversineM(driverPos.lat, driverPos.lon, etaTarget.lat, etaTarget.lon) / 500))
      : null;
  // Teks banner ETA (dipulihkan 11 Des 10:14 WIB atas perintah Andrea:
  // lingkaran bulat dihapus, banner biru yang sudah dibuat sebelumnya
  // yang dipakai — estimasi tetap tampil saat menuju jemput DAN saat
  // sudah bersama driver menuju tujuan).
  const etaText =
    orderStatus === "ARRIVED"
      ? t("dash.tracker.arrived")
      : orderStatus === "IN_TRIP"
        ? etaMinutes != null
          ? t("dash.tracker.etaDest").replace("{n}", String(etaMinutes))
          : t("dash.tracker.onTrip")
        : orderStatus === "ASSIGNED"
          ? etaMinutes != null
            ? t("dash.tracker.etaPickup").replace("{n}", String(etaMinutes))
            : t("dash.tracker.waitingLocShort")
          : null;

  // Judul keadaan trip di bawah peta (pola contoh Gojek/Grab 11 Des 10:07 WIB).
  const headline =
    orderStatus === "ARRIVED"
      ? t("dash.tracker.headlineArrived")
      : orderStatus === "IN_TRIP"
        ? t("dash.tracker.headlineTrip")
        : driverPos
          ? t("dash.tracker.headlinePickup")
          : t("dash.tracker.headlineWaiting");
  const subline =
    orderStatus === "ARRIVED"
      ? t("dash.tracker.subArrived")
      : orderStatus === "IN_TRIP"
        ? t("dash.tracker.subTrip")
        : driverPos
          ? t("dash.tracker.subPickup")
          : t("dash.tracker.subWaiting");

  // Pusatkan peta ke posisi driver (bila ada), kalau tidak ke rute.
  function locate() {
    const map = mapRef.current;
    if (!map) return;
    if (driverPos) {
      map.panTo([driverPos.lon, driverPos.lat]);
      map.setZoom(Math.max(map.getZoom(), 15));
      return;
    }
    const pts = [];
    if (pickup) pts.push([pickup.lon, pickup.lat]);
    if (dest) pts.push([dest.lon, dest.lat]);
    if (pts.length >= 2) {
      const lons = pts.map((p) => p[0]);
      const lats = pts.map((p) => p[1]);
      map.fitBounds(
        [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        { padding: 40 }
      );
    } else if (pts.length === 1) {
      map.setCenter(pts[0]);
      map.setZoom(14);
    }
  }

  return (
    <div className="tracker-box">
      <div className="tracker-head">
        <h3 style={{ margin: 0 }}>{t("dash.tracker.title")}</h3>
        {driverPos ? (
          <>
            <FreshnessBadge updatedAt={driverPos.updated_at} />
            <span className="badge" style={{ background: "var(--surface-muted)", color: "var(--muted)" }}>
              {connected ? t("dash.tracker.live") : transport === "polling" ? t("dash.tracker.polling") : t("dash.tracker.connecting")}
            </span>
          </>
        ) : driverAssigned ? (
          <span className="badge" style={{ background: "#e8f7ee", color: "#0a7d3b" }}>{t("dash.tracker.assigned")}</span>
        ) : (
          <span className="badge" style={{ background: "var(--surface-muted)", color: "var(--muted)" }}>{t("dash.tracker.waiting")}</span>
        )}
      </div>
      <div className="tt-map-wrap" style={{ height, marginTop: "0.75rem", position: "relative" }}>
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
        {/* Kartu alamat di atas peta (pola Gojek, Andrea 11 Des 09:59 WIB):
            jemput + tujuan, tanpa tombol Edit — alamat tidak bisa diubah
            saat trip sudah berjalan. Ikon panah hijau (jemput) + titik
            oranye (tujuan) mengikuti pola fungsional kartu alamat Gojek;
            identitas tetap biru Tinulung. */}
        {status === "ready" && (pickupLabel || destLabel) && (
          <div
            style={{
              position: "absolute", top: "0.6rem", left: "0.6rem", right: "0.6rem",
              background: "var(--surface)", borderRadius: "16px", padding: "0.5rem 0.75rem",
              boxShadow: "0 2px 10px rgba(0,0,0,.18)", zIndex: 5,
            }}
          >
            {pickupLabel && (
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem", fontWeight: 600 }}>
                <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", background: "#16a34a", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></svg>
                </span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pickupLabel}</span>
              </div>
            )}
            {pickupLabel && destLabel && <div style={{ height: 1, background: "var(--line, #e2e8f0)", margin: "0.35rem 0 0.35rem 1.7rem" }} />}
            {destLabel && (
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem", fontWeight: 600 }}>
                <span aria-hidden="true" style={{ width: 20, height: 20, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#f97316", border: "2px solid #fff", boxShadow: "0 0 0 2px #fed7aa" }} />
                </span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{destLabel}</span>
              </div>
            )}
          </div>
        )}
        {/* Tombol kanan peta (Andrea 11 Des 10:29 WIB): ke lokasi driver
            + SOS (gulir ke tombol SOS) — mepet di atas banner ETA,
            sejajar tombol kembali. Ikon mode gelap DIHAPUS supaya
            tampilan atas bersih, hanya kartu alamat. */}
        {status === "ready" && (
          <div style={{ position: "absolute", bottom: etaText ? "4.2rem" : "0.6rem", right: "0.6rem", display: "flex", flexDirection: "column", gap: "0.5rem", zIndex: 5 }}>
            <button
              type="button"
              onClick={locate}
              aria-label={t("dash.tracker.locate")}
              title={t("dash.tracker.locate")}
              style={{ width: 44, height: 44, borderRadius: "50%", border: "none", background: "var(--surface)", color: "var(--blue1)", boxShadow: "0 2px 8px rgba(0,0,0,.2)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="8" /></svg>
            </button>
            {onSos && (
              <button
                type="button"
                onClick={onSos}
                aria-label={t("dash.sos.btn")}
                title={t("dash.sos.btn")}
                style={{ width: 44, height: 44, borderRadius: "50%", border: "none", background: "#dc2626", color: "#fff", fontSize: "0.8rem", fontWeight: 800, letterSpacing: "0.02em", boxShadow: "0 2px 8px rgba(0,0,0,.2)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
              >
                SOS
              </button>
            )}
          </div>
        )}
        {/* Tombol kembali (tutup detail trip) — mepet di atas banner ETA,
            pojok kiri bawah peta (Andrea 11 Des 10:29 WIB). */}
        {status === "ready" && onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={t("dash.common.back")}
            title={t("dash.common.back")}
            style={{ position: "absolute", left: "0.6rem", bottom: etaText ? "4.2rem" : "0.6rem", width: 44, height: 44, borderRadius: "50%", border: "none", background: "var(--surface)", color: "var(--ink)", boxShadow: "0 2px 8px rgba(0,0,0,.2)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", zIndex: 5 }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
          </button>
        )}
        {/* Banner ETA biru Tinulung (pola Gojek, hijau diganti biru):
            perkiraan waktu sampai driver — dihitung dari lokasi live
            driver, bukan angka tetap. Tampil saat driver menuju jemput
            (ASSIGNED) dan saat sudah bersama driver menuju tujuan
            (IN_TRIP). */}
        {status === "ready" && etaText && (
          <div
            style={{
              position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 5,
              background: "linear-gradient(135deg, #274ba7, #1b9bff)", color: "#fff",
              display: "flex", alignItems: "center", gap: "0.6rem",
              padding: "0.8rem 1rem", fontSize: "0.95rem", fontWeight: 600,
            }}
          >
            <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: "50%", background: "rgba(255,255,255,.25)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m13 17 5-5-5-5" /><path d="m6 17 5-5-5-5" /></svg>
            </span>
            <span>{etaText}</span>
          </div>
        )}
      </div>
      {/* Judul keadaan trip di bawah peta (pola contoh Gojek/Grab
          11 Des 10:07 WIB) — lingkaran bulat estimasi DIHAPUS atas
          perintah Andrea 11 Des 10:14 WIB, banner di atas yang dipakai. */}
      {status === "ready" && orderStatus && orderStatus !== "SEARCHING" && (
        <div style={{ textAlign: "center", marginTop: "0.75rem" }}>
          <div style={{ fontWeight: 800, fontSize: "1.1rem" }}>{headline}</div>
          <div style={{ fontSize: "0.9rem", color: "var(--muted, #64748b)", marginTop: "0.15rem" }}>{subline}</div>
        </div>
      )}
      {!driverPos && !apiDown && !driverAssigned && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>{t("dash.tracker.noDriver")}</p>
      )}
      {!driverPos && !apiDown && driverAssigned && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>{t("dash.tracker.waitingLoc")}</p>
      )}
      {apiDown && (
        <p className="sheet-hint" style={{ marginTop: "0.75rem" }}>{t("dash.tracker.apiDown")}</p>
      )}
    </div>
  );
}
