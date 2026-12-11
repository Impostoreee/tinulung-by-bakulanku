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

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "1rem" }}>
      <h1 style={{ fontSize: "1.25rem", fontWeight: 800, margin: "0.25rem 0 0.1rem" }}>
        {t("dash.share.trackTitle")}
      </h1>
      <p style={{ color: "var(--muted, #64748b)", fontSize: "0.9rem", margin: "0 0 1rem" }}>
        Tinulung
        {serviceLabel ? ` · ${serviceLabel}` : ""}
      </p>

      {state === "loading" && <p>{t("dash.share.trackLoading")}</p>}

      {state === "invalid" && (
        <div
          style={{
            padding: "1rem",
            border: "1px solid var(--line, #e2e8f0)",
            borderRadius: 16,
            background: "var(--surface, #fff)",
          }}
        >
          <p style={{ margin: 0 }}>{t("dash.share.trackInvalid")}</p>
        </div>
      )}

      {state === "ready" && trip && (
        <>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              flexWrap: "wrap",
              marginBottom: "0.75rem",
            }}
          >
            <span
              style={{
                fontSize: "0.8rem",
                fontWeight: 700,
                padding: "0.25rem 0.75rem",
                borderRadius: 999,
                background: trip.live ? "#dcfce7" : "#f1f5f9",
                color: trip.live ? "#166534" : "#475569",
              }}
            >
              {trip.live
                ? trip.status === "IN_TRIP"
                  ? t("dash.tracker.onTrip")
                  : trip.status === "ARRIVED"
                    ? t("dash.tracker.arrived")
                    : t("dash.tracker.headlinePickup")
                : trip.status === "COMPLETED"
                  ? t("dash.share.trackCompleted")
                  : trip.status === "CANCELLED"
                    ? t("dash.share.trackCancelled")
                    : trip.status}
            </span>
            {trip.live && etaMinutes != null && (
              <span style={{ fontSize: "0.9rem", fontWeight: 700 }}>
                {trip.status === "IN_TRIP"
                  ? t("dash.tracker.etaDest").replace("{n}", String(etaMinutes))
                  : t("dash.tracker.etaPickup").replace("{n}", String(etaMinutes))}
              </span>
            )}
            {trip.live && !driverPos && (
              <span style={{ fontSize: "0.9rem", color: "var(--muted, #64748b)" }}>
                {t("dash.share.trackWaitingLoc")}
              </span>
            )}
          </div>

          {trip.live && (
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
          )}

          <div
            style={{
              marginTop: "0.75rem",
              padding: "1rem",
              border: "1px solid var(--line, #e2e8f0)",
              borderRadius: 16,
              background: "var(--surface, #fff)",
              display: "grid",
              gap: "0.6rem",
              fontSize: "0.95rem",
            }}
          >
            {driverLine && (
              <div>
                <div style={{ fontSize: "0.8rem", color: "var(--muted, #64748b)" }}>
                  {t("dash.share.trackDriver")}
                </div>
                <div style={{ fontWeight: 700 }}>{driverLine}</div>
              </div>
            )}
            {trip.pickup?.address && (
              <div>
                <div style={{ fontSize: "0.8rem", color: "var(--muted, #64748b)" }}>
                  {t("dash.map.pickupLabel")}
                </div>
                <div>{trip.pickup.address}</div>
              </div>
            )}
            {trip.destination?.address && (
              <div>
                <div style={{ fontSize: "0.8rem", color: "var(--muted, #64748b)" }}>
                  {t("dash.map.destLabel")}
                </div>
                <div>{trip.destination.address}</div>
              </div>
            )}
          </div>

          <p style={{ fontSize: "0.85rem", color: "var(--muted, #64748b)", marginTop: "0.75rem" }}>
            {t("dash.share.trackNote")}
          </p>
        </>
      )}
    </div>
  );
}
