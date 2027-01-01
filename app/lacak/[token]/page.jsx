// Halaman publik /lacak/[token] — penerima tautan berbagi perjalanan
// (ITEM 7, 11 Des 2026). TANPA login: token di URL adalah satu-satunya
// kredensial, diverifikasi server di GET /api/tinulung/track/[token].
//
// Yang tampil: peta (TomTomMap) + posisi driver + ETA + status trip +
// alamat jemput/tujuan + nama depan driver dan kendaraan. Yang TIDAK
// PERNAH tampil di sini: nomor HP siapa pun, nama lengkap driver,
// nama/HP pelanggan, chat, tombol telepon, tarif.
// Bila trip sudah selesai/batal: hanya status akhirnya, tanpa posisi
// live. Bila token tidak dikenal/dicabut/kedaluwarsa: pesan tidak
// berlaku (tanpa membedakan penyebabnya).
//
// GARIS RUTE + KESEGARAN + KAMERA (inspeksi 11 Des 2026 temuan 17/18):
// garis rute jemput→tujuan dari geometri rute jalan TomTom (sekali per
// titik, bukan per polling; gagal routing = garis lurus antar titik
// yang ada). Lencana kesegaran posisi driver tampil dari data server
// (freshness + last_location_at). ETA dari posisi basi (>60 dtk)
// diberi tanda umur posisi; >=300 dtk angka ETA tidak ditampilkan.
// Kamera peta tidak ter-reset polling 10 detik (preserveCamera) —
// hanya fit pertama / saat status trip berubah.
"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { useTheme } from "../../components/ThemeProvider";
import TomTomMap from "../../components/TomTomMap";
import FreshnessBadge from "../../components/FreshnessBadge";
import { routeVia, isTomTomConfigured } from "../../lib/tomtom";

// Jarak lurus (haversine) untuk perkiraan waktu sampai driver —
// 30 km/jam = 500 m/menit, konstanta yang sama dengan dispatch dan
// DriverTracker di halaman trip pelanggan.
function haversineM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

const POLL_MS = 10000;

export default function TrackTripPage({ params }) {
  const { token } = use(params);
  const { t, lang } = useLanguage();
  const { theme } = useTheme();
  const [state, setState] = useState("loading"); // loading | invalid | ready
  const [trip, setTrip] = useState(null);
  const timerRef = useRef(null);
  const [fetchedRoute, setFetchedRoute] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const load = useCallback(async () => {
    const r = await apiFetch(`/track/${encodeURIComponent(token)}`);
    if (!r.ok) {
      setState("invalid");
      setTrip(null);
      return;
    }
    setTrip(r.data);
    setState("ready");
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  // Polling berkala hanya selama trip masih live; trip selesai/batal
  // tidak perlu di-poll lagi (datanya final).
  useEffect(() => {
    if (state !== "ready" || !trip?.live) return undefined;
    timerRef.current = setInterval(load, POLL_MS);
    return () => clearInterval(timerRef.current);
  }, [state, trip?.live, load]);

  const driverPos = trip?.driver_location
    ? { lat: Number(trip.driver_location.lat), lng: Number(trip.driver_location.lng) }
    : null;
  // Objek titik dimemo per nilai koordinat: polling 10 detik tidak
  // membuat identitas baru yang menggambar ulang seluruh peta.
  const pickupLat = trip?.pickup?.lat != null ? Number(trip.pickup.lat) : null;
  const pickupLng = trip?.pickup?.lng != null ? Number(trip.pickup.lng) : null;
  const destLat = trip?.destination?.lat != null ? Number(trip.destination.lat) : null;
  const destLng = trip?.destination?.lng != null ? Number(trip.destination.lng) : null;
  const pickup = useMemo(
    () =>
      pickupLat != null && pickupLng != null
        ? { lat: pickupLat, lon: pickupLng, label: trip?.pickup?.address || t("dash.map.pickupLabel") }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pickupLat, pickupLng],
  );
  const dest = useMemo(
    () =>
      destLat != null && destLng != null
        ? { lat: destLat, lon: destLng, label: trip?.destination?.address || t("dash.map.destLabel") }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [destLat, destLng],
  );
  const onlineDrivers = useMemo(
    () =>
      driverPos
        ? [{ lat: driverPos.lat, lng: driverPos.lng, vehicle_type: trip?.driver?.vehicle_type }]
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [driverPos?.lat, driverPos?.lng, trip?.driver?.vehicle_type],
  );
  const route = useMemo(() => {
    if (fetchedRoute && fetchedRoute.length > 1) return fetchedRoute;
    if (pickup && dest) return [[pickup.lat, pickup.lon], [dest.lat, dest.lon]];
    return null;
  }, [fetchedRoute, pickup, dest]);

  // Geometri rute jalan asli jemput→tujuan, sekali per kombinasi titik.
  useEffect(() => {
    if (!pickup || !dest || !isTomTomConfigured()) return undefined;
    let cancelled = false;
    routeVia([pickup, dest])
      .then((r) => {
        if (!cancelled && r?.geometry?.length > 1) setFetchedRoute(r.geometry);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [pickup, dest]);

  // Umur posisi menua mengikuti waktu nyata di antara polling.
  useEffect(() => {
    if (!trip?.live) return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, [trip?.live]);

  // ETA: menuju jemput saat ASSIGNED, menuju tujuan saat IN_TRIP.
  const etaTarget =
    trip?.status === "IN_TRIP" ? dest : trip?.status === "ASSIGNED" ? pickup : null;
  const etaMinutes =
    driverPos && etaTarget
      ? Math.max(1, Math.ceil(haversineM(driverPos.lat, driverPos.lng, etaTarget.lat, etaTarget.lon) / 500))
      : null;
  // Umur posisi driver dari server (last_location_at): >60 dtk basi
  // (ETA diberi tanda), >=300 dtk kedaluwarsa (tanpa angka ETA).
  const posUpdatedAt =
    trip?.driver_location?.last_location_at || trip?.driver_location?.updated_at || null;
  const posAgeSec = posUpdatedAt
    ? Math.max(0, Math.round((nowTick - new Date(posUpdatedAt).getTime()) / 1000))
    : null;
  const etaStale = posAgeSec != null && posAgeSec > 60 && posAgeSec < 300;
  // Jam sampai HH.MM hanya saat IN_TRIP (ETA menuju tujuan) dan
  // posisi belum kedaluwarsa: sekarang + etaMinutes haversine dari
  // posisi driver asli. Saat ASSIGNED ETA adalah ke titik jemput,
  // bukan jam sampai tujuan, jadi tidak ditampilkan sebagai sampai.
  const arriveClock = trip?.status === "IN_TRIP" && etaMinutes != null
    && !(posAgeSec != null && posAgeSec >= 300)
    ? (() => {
      const d = new Date(nowTick + etaMinutes * 60000);
      return `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
    })()
    : null;
  const etaExpired = posAgeSec != null && posAgeSec >= 300;
  const posAgeText =
    posAgeSec == null
      ? ""
      : posAgeSec < 120
        ? t("dash.tracker.posAgeSec").replace("{sec}", String(posAgeSec))
        : t("dash.tracker.posAgeMin").replace("{min}", String(Math.floor(posAgeSec / 60)));

  const serviceLabel = [trip?.service_type, trip?.variant].filter(Boolean).join(" ");
  const driverLine = trip?.driver
    ? [
        trip.driver.first_name,
        [trip.driver.vehicle_brand, trip.driver.vehicle_plate].filter(Boolean).join(" · "),
      ]
        .filter(Boolean)
        .join(" — ")
    : null;

  // Teks status yang sama seperti sebelumnya, hanya dipindah ke
  // variabel supaya tampil sebagai judul sheet (11 Des 2026, gaya
  // UI referensi kelompok E). Pesan tidak berubah.
  const statusText = !trip
    ? ""
    : trip.live
      ? trip.status === "IN_TRIP"
        ? t("dash.tracker.onTrip")
        : trip.status === "ARRIVED"
          ? t("dash.tracker.arrived")
          : t("dash.tracker.headlinePickup")
      : trip.status === "COMPLETED"
        ? t("dash.share.trackCompleted")
        : trip.status === "CANCELLED"
          ? t("dash.share.trackCancelled")
          : trip.status;

  return (
    <div className="lc-page">
      <div className="lc-head">
        <h1 className="ui-screen-title">{t("dash.share.trackTitle")}</h1>
        <p className="ui-meta">
          Tinulung
          {serviceLabel ? ` · ${serviceLabel}` : ""}
        </p>
      </div>

      {state === "loading" && <p className="ui-meta">{t("dash.share.trackLoading")}</p>}

      {state === "invalid" && (
        <div className="ui-card lc-invalid">
          <div className="ui-handle" aria-hidden="true" />
          <p>{t("dash.share.trackInvalid")}</p>
        </div>
      )}

      {state === "ready" && trip && (
        <>
          {trip.live && (
            <div className="lc-map">
              <TomTomMap
                pickup={pickup}
                dest={dest}
                route={route}
                height={320}
                preserveCamera
                cameraKey={trip.status}
                onlineDrivers={onlineDrivers}
                dark={theme === "dark"}
                mono
                smoothDrivers
                animateRoute
              />
            </div>
          )}

          <div className="ui-sheet lc-sheet">
            <div className="ui-handle" aria-hidden="true" />
            <div className="lc-status-row">
              <h2 className="lc-status-title">{statusText}</h2>
              {trip.live && etaMinutes != null && !etaExpired && (
                <span className="lc-eta">
                  {trip.status === "IN_TRIP"
                    ? t("dash.tracker.etaDest").replace("{n}", String(etaMinutes))
                    : t("dash.tracker.etaPickup").replace("{n}", String(etaMinutes))}
                  {arriveClock
                    ? ` \u00b7 ${lang === "en" ? "arrive" : "sampai"} ${arriveClock}`
                    : ""}
                  {etaStale
                    ? ` · ${t("dash.tracker.etaStaleNote").replace("{age}", posAgeText)}`
                    : ""}
                </span>
              )}
              {trip.live && etaMinutes != null && etaExpired && (
                <span className="lc-eta lc-eta--stale">
                  {t("dash.tracker.etaStaleExpired").replace("{age}", posAgeText)}
                </span>
              )}
              {trip.live && !driverPos && (
                <span className="ui-meta">{t("dash.share.trackWaitingLoc")}</span>
              )}
            </div>

            {trip.live && driverPos && (
              <div className="lc-fresh-row">
                <FreshnessBadge
                  updatedAt={posUpdatedAt}
                  serverFreshness={trip.driver_location?.freshness || null}
                />
              </div>
            )}

            {(trip.pickup?.address || trip.destination?.address) && (
              <div className="lc-route">
                {trip.pickup?.address && (
                  <div className="ui-route-row">
                    <span className="ui-route-dot ui-route-dot--from" aria-hidden="true" />
                    <span className="lc-route-text">
                      <span className="lc-route-label">{t("dash.map.pickupLabel")}</span>
                      <span className="lc-route-addr">{trip.pickup.address}</span>
                    </span>
                  </div>
                )}
                {trip.destination?.address && (
                  <div className="ui-route-row">
                    <span className="ui-route-dot ui-route-dot--to" aria-hidden="true" />
                    <span className="lc-route-text">
                      <span className="lc-route-label">{t("dash.map.destLabel")}</span>
                      <span className="lc-route-addr">{trip.destination.address}</span>
                    </span>
                  </div>
                )}
              </div>
            )}

            {driverLine && (
              <div className="lc-driver">
                <span className="ui-tile ui-tile--blue" aria-hidden="true">
                  {(trip.driver?.first_name || driverLine).charAt(0).toUpperCase()}
                </span>
                <span className="lc-driver-main">
                  <span className="lc-driver-label">{t("dash.share.trackDriver")}</span>
                  <span className="lc-driver-line">{driverLine}</span>
                </span>
              </div>
            )}
          </div>

          <p className="ui-meta lc-note">{t("dash.share.trackNote")}</p>
        </>
      )}
    </div>
  );
}
