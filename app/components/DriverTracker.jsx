"use client";
import { useEffect, useRef, useState } from "react";
import { MADIUN_CENTER, MADIUN_ZOOM, loadTomTomMap, isTomTomConfigured, tomtomMapStyle, routeVia } from "../lib/tomtom";
import { apiFetch, TRACK_POLL_MS, customerHeaders } from "../lib/tinulung-api";
import { useTinulungRealtime } from "../lib/tinulung-realtime-client";
import { interpolatePoint, prefersReducedMotion, shouldAnimateMove } from "../lib/map-motion";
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
//
// GARIS RUTE + KAMERA + ETA BASI (inspeksi 11 Des 2026 temuan 17/18):
// garis rute jemput→(stop)→tujuan digambar dari geometri rute jalan
// TomTom (routeVia, sekali per kombinasi titik — bukan per polling);
// bila routing gagal, garis lurus antar titik order yang ada dipakai
// (bukan rute karangan). Kamera hanya di-fit saat titik/rute pertama
// tampil atau status trip berubah — polling posisi tidak me-reset
// zoom/geser manual pelanggan. ETA dari posisi driver yang basi
// (>60 detik) diberi tanda umur posisinya; posisi >=300 detik
// (kedaluwarsa, ambang yang sama dengan lencana kesegaran) tidak
// lagi menampilkan angka ETA.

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
export default function DriverTracker({ orderId, pickup = null, dest = null, stops = [], route = null, height = 300, pickupLabel = null, destLabel = null, orderStatus = null, onBack = null, onSos = null }) {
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
  // Geometri rute jalan hasil routeVia ([[lat, lon], ...]) + jam
  // berjalan supaya umur posisi/ETA basi ikut menua tanpa polling baru.
  const [fetchedRoute, setFetchedRoute] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const fittedKeyRef = useRef(null);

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

  // Titik rute order (jemput -> stop -> tujuan) + kuncinya: identitas
  // objek pickup/dest berubah tiap polling Aktivitas, jadi semua efek
  // peta dikunci ke nilai koordinatnya, bukan identitas objek.
  const stopPoints = (Array.isArray(stops) ? stops : [])
    .map((st) => ({ lat: Number(st?.lat), lon: Number(st?.lng ?? st?.lon) }))
    .filter((st) => Number.isFinite(st.lat) && Number.isFinite(st.lon));
  const routePoints = [pickup, ...stopPoints, dest].filter(
    (pt) => pt && Number.isFinite(Number(pt.lat)) && Number.isFinite(Number(pt.lon)),
  );
  const routePointsKey = routePoints.map((pt) => `${pt.lat},${pt.lon}`).join("|");
  const effectiveRoute =
    route && route.length > 1
      ? route
      : fetchedRoute && fetchedRoute.length > 1
        ? fetchedRoute
        : routePoints.length > 1
          ? routePoints.map((pt) => [Number(pt.lat), Number(pt.lon)])
          : null;
  const effectiveRouteKey = effectiveRoute
    ? `${effectiveRoute.length}:${effectiveRoute[0]}:${effectiveRoute[effectiveRoute.length - 1]}`
    : "";

  // Geometri rute jalan asli, sekali per kombinasi titik order.
  useEffect(() => {
    if (route && route.length > 1) return undefined;
    if (routePoints.length < 2 || !isTomTomConfigured()) return undefined;
    let cancelled = false;
    routeVia(routePoints.map((pt) => ({ lat: Number(pt.lat), lon: Number(pt.lon) })))
      .then((r) => {
        if (!cancelled && r?.geometry?.length > 1) setFetchedRoute(r.geometry);
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routePointsKey]);

  // Umur posisi driver menua mengikuti waktu nyata (lencana + ETA).
  useEffect(() => {
    if (!driverPos?.updated_at) return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, [driverPos?.updated_at]);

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
    if (effectiveRoute && effectiveRoute.length > 1) {
      const coords = effectiveRoute.map(([lat, lon]) => [lon, lat]);
      map.addSource("tt-route", {
        type: "geojson",
        data: { type: "Feature", geometry: { type: "LineString", coordinates: coords } },
      });
      map.addLayer({ id: "tt-route", type: "line", source: "tt-route", paint: { "line-color": "#1b9bff", "line-width": 5, "line-opacity": 0.9 } });
      coords.forEach((p) => bounds.push(p));
    }
    if (posRef.current) bounds.push([posRef.current.lon, posRef.current.lat]);
    // Kamera: fit hanya saat kombinasi titik/rute/status berubah
    // (termasuk pertama kali tampil) — bukan tiap polling/gambar ulang,
    // supaya zoom/geser manual pelanggan tidak ter-reset.
    const fitKey = `${routePointsKey}#${effectiveRouteKey}#${orderStatus || ""}`;
    if (fittedKeyRef.current === fitKey) return;
    fittedKeyRef.current = fitKey;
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
  }, [routePointsKey, effectiveRouteKey, orderStatus, mapReady]);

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
    if (animRef.current) cancelAnimationFrame(animRef.current);
    // Batch 3: lompatan jauh (koreksi GPS) snap, reduced-motion snap.
    if (prefersReducedMotion() || !shouldAnimateMove(from, to)) {
      markerRef.current.setLngLat([to.lon, to.lat]);
      posRef.current = to;
      return undefined;
    }
    const start = performance.now();
    const duration = 1000;
    function step(now) {
      const p = Math.min(1, (now - start) / duration);
      const cur = interpolatePoint(from, to, p);
      markerRef.current.setLngLat([cur.lon, cur.lat]);
      posRef.current = cur;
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
  // Umur posisi driver: >60 dtk = basi (ETA diberi tanda), >=300 dtk =
  // kedaluwarsa (angka ETA tidak ditampilkan — jangan mengarang).
  const posAgeSec = driverPos?.updated_at
    ? Math.max(0, Math.round((nowTick - new Date(driverPos.updated_at).getTime()) / 1000))
    : null;
  const etaStale = posAgeSec != null && posAgeSec > 60 && posAgeSec < 300;
  const etaExpired = posAgeSec != null && posAgeSec >= 300;
  const posAgeText =
    posAgeSec == null
      ? ""
      : posAgeSec < 120
        ? t("dash.tracker.posAgeSec").replace("{sec}", String(posAgeSec))
        : t("dash.tracker.posAgeMin").replace("{min}", String(Math.floor(posAgeSec / 60)));
  // Teks banner ETA (dipulihkan 11 Des 10:14 WIB atas perintah Andrea:
  // lingkaran bulat dihapus, banner biru yang sudah dibuat sebelumnya
  // yang dipakai — estimasi tetap tampil saat menuju jemput DAN saat
  // sudah bersama driver menuju tujuan).
  const etaBaseText =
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
  const etaText =
    etaBaseText && etaMinutes != null && etaExpired
      ? t("dash.tracker.etaStaleExpired").replace("{age}", posAgeText)
      : etaBaseText && etaMinutes != null && etaStale
        ? `${etaBaseText} · ${t("dash.tracker.etaStaleNote").replace("{age}", posAgeText)}`
        : etaBaseText;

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
        <h3 className="ui-section-title" style={{ margin: 0 }}>{t("dash.tracker.title")}</h3>
        {driverPos ? (
          <>
            <FreshnessBadge updatedAt={driverPos.updated_at} />
            <span className="trip-badge">
              {connected ? t("dash.tracker.live") : transport === "polling" ? t("dash.tracker.polling") : t("dash.tracker.connecting")}
            </span>
          </>
        ) : driverAssigned ? (
          <span className="trip-badge trip-badge--ok">{t("dash.tracker.assigned")}</span>
        ) : (
          <span className="trip-badge">{t("dash.tracker.waiting")}</span>
        )}
      </div>
      <div className="tt-map-wrap trip-map" style={{ height, marginTop: "0.75rem", position: "relative" }}>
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
            saat trip sudah berjalan. Kartu rute pola referensi
            (.ui-route-card, Kelompok F 11 Des 2026): titik hijau jemput
            + kotak biru Tinulung tujuan (Andrea 11 Des 19:05 WIB). */}
        {status === "ready" && (pickupLabel || destLabel) && (
          <div className="ui-route-card trip-addr">
            {pickupLabel && (
              <div className="ui-route-row">
                <span className="ui-route-dot ui-route-dot--from" aria-hidden="true" />
                <span className="ui-route-text">{pickupLabel}</span>
              </div>
            )}
            {destLabel && (
              <div className="ui-route-row">
                <span className="ui-route-dot ui-route-dot--to" aria-hidden="true" />
                <span className="ui-route-text">{destLabel}</span>
              </div>
            )}
          </div>
        )}
        {/* Tombol kanan peta (Andrea 11 Des 10:29 WIB): ke lokasi driver
            + SOS (gulir ke tombol SOS) — mepet di atas banner ETA,
            sejajar tombol kembali. Ikon mode gelap DIHAPUS supaya
            tampilan atas bersih, hanya kartu alamat. */}
        {status === "ready" && (
          <div className="trip-map-btns" style={{ bottom: etaText ? "4.2rem" : "0.6rem" }}>
            <button
              type="button"
              onClick={locate}
              aria-label={t("dash.tracker.locate")}
              title={t("dash.tracker.locate")}
              className="trip-round"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="8" /></svg>
            </button>
            {onSos && (
              <button
                type="button"
                onClick={onSos}
                aria-label={t("dash.sos.btn")}
                title={t("dash.sos.btn")}
                className="trip-round trip-round--sos"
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
            className="trip-round trip-round--back"
            style={{ bottom: etaText ? "4.2rem" : "0.6rem" }}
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
          <div className="trip-eta">
            <span className="trip-eta-ico" aria-hidden="true">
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
        <div className="ui-sheet trip-sheet trip-headline">
          <div className="ui-handle" aria-hidden="true" />
          <p className="ui-screen-title">{headline}</p>
          <p className="ui-meta">{subline}</p>
        </div>
      )}
      {!driverPos && !apiDown && !driverAssigned && (
        <p className="sheet-hint">{t("dash.tracker.noDriver")}</p>
      )}
      {!driverPos && !apiDown && driverAssigned && (
        <p className="sheet-hint">{t("dash.tracker.waitingLoc")}</p>
      )}
      {apiDown && (
        <p className="sheet-hint">{t("dash.tracker.apiDown")}</p>
      )}
    </div>
  );
}
