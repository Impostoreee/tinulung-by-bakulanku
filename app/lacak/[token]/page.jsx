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
"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import TomTomMap from "../../components/TomTomMap";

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
  const [state, setState] = useState("loading"); // loading | invalid | ready
  const [trip, setTrip] = useState(null);
  const timerRef = useRef(null);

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
  const pickup = trip?.pickup?.lat != null && trip?.pickup?.lng != null
    ? { lat: Number(trip.pickup.lat), lon: Number(trip.pickup.lng), label: trip.pickup.address || t("dash.map.pickupLabel") }
    : null;
  const dest = trip?.destination?.lat != null && trip?.destination?.lng != null
    ? { lat: Number(trip.destination.lat), lon: Number(trip.destination.lng), label: trip.destination.address || t("dash.map.destLabel") }
    : null;

  // ETA: menuju jemput saat ASSIGNED, menuju tujuan saat IN_TRIP.
  const etaTarget =
    trip?.status === "IN_TRIP" ? dest : trip?.status === "ASSIGNED" ? pickup : null;
  const etaMinutes =
    driverPos && etaTarget
      ? Math.max(1, Math.ceil(haversineM(driverPos.lat, driverPos.lng, etaTarget.lat, etaTarget.lon) / 500))
      : null;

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
                height={320}
                onlineDrivers={
                  driverPos
                    ? [{ lat: driverPos.lat, lng: driverPos.lng, vehicle_type: trip.driver?.vehicle_type }]
                    : []
                }
              />
            </div>
          )}

          <div className="ui-sheet lc-sheet">
            <div className="ui-handle" aria-hidden="true" />
            <div className="lc-status-row">
              <h2 className="lc-status-title">{statusText}</h2>
              {trip.live && etaMinutes != null && (
                <span className="lc-eta">
                  {trip.status === "IN_TRIP"
                    ? t("dash.tracker.etaDest").replace("{n}", String(etaMinutes))
                    : t("dash.tracker.etaPickup").replace("{n}", String(etaMinutes))}
                </span>
              )}
              {trip.live && !driverPos && (
                <span className="ui-meta">{t("dash.share.trackWaitingLoc")}</span>
              )}
            </div>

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
