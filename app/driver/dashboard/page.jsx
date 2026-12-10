"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { rupiah, orderNeedsPhotos } from "../../lib/fares";
import {
  apiFetch, getDriverSession, setDriverSession,
  statusLabel, formatDateTime, driverHeaders,
} from "../../lib/tinulung-api";
import { useLanguage } from "../../components/LanguageProvider";
import { driverDict } from "../../lib/i18n/driver";
import LanguageChip from "../LanguageChip";
import FreshnessBadge from "../../components/FreshnessBadge";
import OrderChat from "../../components/OrderChat";
import DriverOfferCard from "../../components/DriverOfferCard";

// Sudut arah (bearing) dari dua titik GPS, derajat 0–359,9 (0 = utara).
// Dipakai supaya pin driver di peta pelanggan berputar mengikuti arah
// jalan (pola Kemana: Position.angle). coords.heading dari browser
// dipakai bila tersedia, kalau tidak dihitung dari posisi sebelumnya.
function bearingBetween(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// Jarak pendekatan dua titik GPS (meter) — untuk mengabaikan bearing
// dari pergeseran GPS yang terlalu kecil (noise).
function approxMeters(a, b) {
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((a.lat * Math.PI) / 180);
  const dx = (b.lng - a.lng) * mPerDegLng;
  const dy = (b.lat - a.lat) * mPerDegLat;
  return Math.hypot(dx, dy);
}

// Kotak foto bukti untuk layanan antar/belanja/makanan (aturan Andrea
// 11 Des 2026, migrasi 018): driver wajib mengunggah foto PICKUP
// (pesanan diambil) sebelum mulai perjalanan dan foto DELIVERY (pesanan
// diterima) sebelum menyelesaikan order. Server menolak transisi tanpa
// foto; tombol di sini juga dikunci sampai fotonya ada supaya driver
// tidak menekan sia-sia.
function OrderPhotoBox({ order, onUploaded, td }) {
  const [uploading, setUploading] = useState(null);
  const [uploadMsg, setUploadMsg] = useState("");
  const photos = Array.isArray(order.order_photos) ? order.order_photos : [];
  const pickup = photos.find((p) => p.photo_type === "PICKUP") || null;
  const delivery = photos.find((p) => p.photo_type === "DELIVERY") || null;
  const status = String(order.status || "").toUpperCase();

  async function uploadPhoto(type, file) {
    if (!file) return;
    setUploading(type);
    setUploadMsg("");
    const form = new FormData();
    form.append("photo_type", type);
    form.append("file", file);
    let res;
    try {
      res = await fetch(`/api/tinulung/orders/${order.id}/photos`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
    } catch {
      setUploading(null);
      setUploadMsg(td("drv.dash.photoUploadFail"));
      return;
    }
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    setUploading(null);
    if (res.ok && raw?.ok) {
      setUploadMsg(td("drv.dash.photoUploaded"));
      onUploaded();
    } else {
      setUploadMsg(raw?.error ? td("drv.dash.photoUploadFailGeneric", { error: raw.error }) : td("drv.dash.photoUploadFail"));
    }
  }

  function section(type, photo, titleKey, hintKey) {
    const busy = uploading === type;
    return (
      <div style={{ borderTop: "1px solid var(--line)", paddingTop: "0.75rem", marginTop: "0.75rem" }}>
        <p style={{ margin: "0 0 0.25rem", fontWeight: 700 }}>{td(titleKey)}</p>
        <p style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", color: "#5b6b8c" }}>{td(hintKey)}</p>
        {photo && (
          <p style={{ margin: "0 0 0.5rem" }}>
            <img src={photo.url} alt={td(titleKey)} className="ord-photo-thumb" />
          </p>
        )}
        <label className="btn btn-ghost" style={{ cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1 }}>
          {busy ? td("drv.dash.photoUploading") : td("drv.dash.photoChoose")}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            disabled={busy}
            onChange={(e) => { uploadPhoto(type, e.target.files?.[0]); e.target.value = ""; }}
          />
        </label>
      </div>
    );
  }

  return (
    <div>
      {(status === "ARRIVED" || status === "IN_TRIP") &&
        section("PICKUP", pickup, "drv.dash.photoPickupTitle", "drv.dash.photoPickupHint")}
      {status === "IN_TRIP" &&
        section("DELIVERY", delivery, "drv.dash.photoDeliveryTitle", "drv.dash.photoDeliveryHint")}
      {uploadMsg && <p style={{ margin: "0.5rem 0 0" }}>{uploadMsg}</p>}
    </div>
  );
}

// Dashboard driver: toggle ONLINE/OFFLINE (POST /drivers/[id]/location
// dengan GPS segar + is_online), lokasi GPS terakhir + kesegaran
// (GET /drivers/[id]/location — freshness dihitung server), order aktif
// + riwayat trip (GET /rides/history dengan header driver), dan chat
// order sebagai driver.
//
// Pendapatan driver dibaca dari ledger (GET /drivers/me/earnings):
// total & hari ini + bulan ini + riwayat mutasi DRIVER_PAYABLE.
// Pendapatan HANYA tampil di portal driver — tidak pernah di
// halaman pelanggan.
//
// Dua bahasa (10 Des 2026, i18n batch kedua): kamus drv.* di
// app/lib/i18n/driver.js lewat helper td(); bahasa aktif diteruskan ke
// statusLabel()/formatDateTime() dari tinulung-api.
export default function DriverDashboard() {
  const { lang } = useLanguage();
  const td = (key, vars) => {
    let s = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  const [driver, setDriver] = useState(null);
  const [profile, setProfile] = useState(null); // {name, vehicle_brand, vehicle_plate}
  const [driverIdInput, setDriverIdInput] = useState("");
  const [online, setOnline] = useState(false);
  const [gps, setGps] = useState(null); // {lat, lng, bearing, updated_at, freshness}
  const [gpsError, setGpsError] = useState("");
  const [activeOrder, setActiveOrder] = useState(null);
  const [trips, setTrips] = useState([]);
  const [earnings, setEarnings] = useState(null); // dari GET /drivers/me/earnings (ledger)
  const [earningsError, setEarningsError] = useState("");
  const [loading, setLoading] = useState(false);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const sendingRef = useRef(false);
  const prevPosRef = useRef(null); // posisi GPS sebelumnya (untuk bearing)

  // Trip aktif = ada order ASSIGNED/ARRIVED/IN_TRIP dan driver ONLINE.
  const tripActive =
    online &&
    activeOrder &&
    ["ASSIGNED", "ARRIVED", "IN_TRIP"].includes((activeOrder.status || "").toUpperCase());

  useEffect(() => {
    const s = getDriverSession();
    if (s) setDriver(s);
  }, []);

  const loadAll = useCallback(async (id) => {
    setLoading(true);
    const headers = driverHeaders();
    const [me, loc, rides, earn] = await Promise.all([
      apiFetch(`/drivers?id=${encodeURIComponent(id)}`, { headers }),
      apiFetch(`/drivers/${id}/location`, { headers }),
      apiFetch("/rides/history", { headers }),
      apiFetch("/drivers/me/earnings", { headers }),
    ]);
    setLoading(false);
    if (me.ok || loc.ok || rides.ok || earn.ok) setApiDown(false);
    else setApiDown(true);
    if (me.ok) {
      const d = me.data?.driver || me.data || {};
      if (typeof d.is_online === "boolean") setOnline(d.is_online);
      // Identitas kendaraan (plat) tampil di dashboard driver supaya
      // driver bisa memastikan data yang dilihat penumpang sudah benar.
      if (d.vehicle_plate || d.vehicle_brand || d.name) {
        setProfile({
          name: d.name || null,
          vehicle_brand: d.vehicle_brand || null,
          vehicle_plate: d.vehicle_plate || null,
        });
      }
    }
    if (loc.ok) {
      const l = loc.data || {};
      if (l.last_lat != null && l.last_lng != null) {
        setGps({
          lat: Number(l.last_lat),
          lng: Number(l.last_lng),
          bearing: l.last_bearing != null ? Number(l.last_bearing) : null,
          updated_at: l.last_location_at || null,
          freshness: l.freshness || null,
        });
        prevPosRef.current = { lat: Number(l.last_lat), lng: Number(l.last_lng) };
      }
      if (typeof l.is_online === "boolean") setOnline(l.is_online);
    }
    if (rides.ok) {
      const list = Array.isArray(rides.data) ? rides.data : rides.data?.rides || [];
      const active = list.find((o) => ["SEARCHING", "ASSIGNED", "ARRIVED", "IN_TRIP"].includes((o.status || "").toUpperCase()));
      setActiveOrder(active || null);
      setTrips(list.filter((o) => (o.status || "").toUpperCase() === "COMPLETED"));
      // Detail order aktif (GET /orders/[id]) membawa foto bukti —
      // daftar riwayat tidak memuatnya. Gabungkan supaya kotak foto
      // di bawah selalu menampilkan status unggahan terbaru.
      if (active) {
        const det = await apiFetch(`/orders/${active.id}`, { headers });
        if (det.ok) {
          const full = det.data?.order || det.data || {};
          setActiveOrder((prev) => (prev && prev.id === active.id ? { ...prev, ...full } : prev));
        }
      }
    }
    // Pendapatan dari ledger DRIVER_PAYABLE (bukan kolom saldo).
    if (earn.ok) {
      setEarnings(earn.data || null);
      setEarningsError("");
    } else {
      setEarnings(null);
      setEarningsError(earn.error || "");
    }
  }, []);

  useEffect(() => {
    if (driver?.id) loadAll(driver.id);
  }, [driver, loadAll]);

  // Kirim lokasi otomatis tiap 10 detik selama trip aktif — ini yang
  // menggerakkan pin live di halaman pelanggan: server meneruskan tiap
  // update sebagai event realtime `location:update` (WebSocket bila ada,
  // polling bila tidak). Tanpa ini, posisi driver hanya terkirim saat
  // tombol ONLINE / "Perbarui lokasi saya" ditekan manual. Butuh izin
  // lokasi browser + dashboard tetap terbuka. Satu pengiriman dalam satu
  // waktu (guard sendingRef) supaya tidak menumpuk.
  useEffect(() => {
    if (!tripActive || !driver?.id) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      if (cancelled || sendingRef.current) return;
      const pos = await readGeolocation();
      if (cancelled || !pos) return;
      sendingRef.current = true;
      try {
        await postLocation(
          pos.coords.latitude,
          pos.coords.longitude,
          true,
          bearingFromFix(pos),
        );
      } finally {
        sendingRef.current = false;
      }
    }, 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripActive, driver?.id]);

  function saveDriverId(e) {
    e.preventDefault();
    const id = driverIdInput.trim();
    if (!id) return;
    setDriverSession({ id });
    setDriver({ id });
  }

  function readGeolocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { timeout: 8000 });
    });
  }

  // Bearing dari satu pembacaan GPS: pakai coords.heading bila ada
  // (browser yang sedang bergerak), kalau tidak hitung dari posisi
  // sebelumnya — hanya bila bergeser > 5 m supaya noise GPS tidak
  // membuat panah berputar liar.
  function bearingFromFix(pos) {
    const heading = pos.coords.heading;
    if (Number.isFinite(heading) && heading >= 0 && heading < 360) {
      prevPosRef.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      return Math.round(heading * 10) / 10;
    }
    const prev = prevPosRef.current;
    const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    let bearing = null;
    if (prev && approxMeters(prev, next) > 5) {
      bearing = Math.round(bearingBetween(prev, next) * 10) / 10;
    }
    prevPosRef.current = next;
    return bearing;
  }

  async function postLocation(lat, lng, isOnline, bearing = null) {
    const r = await apiFetch(`/drivers/${driver.id}/location`, {
      method: "POST",
      headers: driverHeaders(),
      body: { lat, lng, bearing, is_online: isOnline },
    });
    if (r.ok) {
      const d = r.data || {};
      setGps({
        lat,
        lng,
        bearing: d.last_bearing != null ? Number(d.last_bearing) : bearing,
        updated_at: d.last_location_at || new Date().toISOString(),
        freshness: d.freshness || null,
      });
      setOnline(d.is_online === true ? true : isOnline);
    }
    return r;
  }

  async function refreshGps() {
    setGpsError("");
    const pos = await readGeolocation();
    if (!pos) { setGpsError(td("drv.dash.gpsError")); return; }
    const r = await postLocation(pos.coords.latitude, pos.coords.longitude, online, bearingFromFix(pos));
    if (!r.ok) setMsg(td("drv.dash.gpsNotSent"));
  }

  async function toggleOnline() {
    if (!driver?.id) return;
    const next = !online;
    setGpsError("");
    const pos = await readGeolocation();
    if (!pos) {
      setMsg(td("drv.dash.onlineNeedGps"));
      return;
    }
    const r = await postLocation(pos.coords.latitude, pos.coords.longitude, next, bearingFromFix(pos));
    if (!r.ok) {
      setMsg(r.error === "unavailable"
        ? td("drv.dash.onlineFail")
        : td("drv.dash.onlineFailGeneric", { error: r.error }));
      return;
    }
    setOnline(next);
    setMsg(next ? td("drv.dash.onlineOn") : td("drv.dash.onlineOff"));
  }

  async function updateOrderStatus(nextStatus) {
    if (!activeOrder?.id) return;
    const r = await apiFetch(`/orders/${activeOrder.id}`, {
      method: "PATCH",
      headers: driverHeaders(),
      body: { to_status: nextStatus, version: activeOrder.version },
    });
    if (r.ok) {
      setMsg(td("drv.dash.statusChanged", { status: statusLabel(nextStatus, lang) }));
      loadAll(driver.id);
    } else {
      setMsg(r.error === "unavailable" ? td("drv.dash.statusFail") : td("drv.dash.statusFailGeneric", { error: r.error }));
    }
  }

  if (!driver) {
    return (
      <>
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.75rem" }}>
          <LanguageChip />
        </div>
        <h1>{td("drv.dash.title")}</h1>
        <p className="lead">{td("drv.dash.enterIdLead")}</p>
        <form onSubmit={saveDriverId} className="card" style={{ maxWidth: 480 }}>
          <div className="field"><label>{td("drv.dash.idLabel")}</label><input value={driverIdInput} onChange={(e) => setDriverIdInput(e.target.value)} placeholder={td("drv.dash.idPh")} /></div>
          <button className="btn" type="submit">{td("drv.dash.enter")}</button>
        </form>
        <p>{td("drv.dash.notRegistered")} <Link href="/driver/daftar">{td("drv.dash.registerHere")}</Link> · <Link href="/driver/dokumen">{td("drv.dash.documents")}</Link></p>
      </>
    );
  }

  // Foto bukti mengunci tombol transisi (aturan 11 Des 2026): tanpa
  // foto PICKUP tidak bisa mulai perjalanan; tanpa foto DELIVERY tidak
  // bisa menyelesaikan order. Server menegakkan hal yang sama.
  const activeNeedsPhotos = activeOrder ? orderNeedsPhotos(activeOrder.service_type) : false;
  const activePhotos = Array.isArray(activeOrder?.order_photos) ? activeOrder.order_photos : [];
  const activeHasPickup = activePhotos.some((p) => p.photo_type === "PICKUP");
  const activeHasDelivery = activePhotos.some((p) => p.photo_type === "DELIVERY");
  const startLocked = activeOrder?.status === "ARRIVED" && activeNeedsPhotos && !activeHasPickup;
  const completeLocked = activeOrder?.status === "IN_TRIP" && activeNeedsPhotos && !activeHasDelivery;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.75rem" }}>
        <LanguageChip />
      </div>
      <h1>{td("drv.dash.title")}</h1>
      <p className="lead">ID: {driver.id}{driver.name ? ` · ${driver.name}` : ""}</p>
      {profile && (profile.vehicle_brand || profile.vehicle_plate) && (
        <p className="lead">
          {td("drv.dash.vehicle")}: {profile.vehicle_brand || "—"}
          {profile.vehicle_plate ? ` · ${td("drv.dash.plate")} ${profile.vehicle_plate}` : ""}
          {profile.vehicle_category === "comfort" ? ` · ${td("drv.dash.comfortTag")}` : ""}
        </p>
      )}
      {msg && <p>{msg}</p>}
      {loading && <p>{td("drv.dash.loading")}</p>}
      {apiDown && <p className="sheet-hint">{td("drv.dash.apiDown")}</p>}

      <DriverOfferCard onRespond={() => loadAll(driver.id)} />

      <div className="grid grid-2">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>{td("drv.dash.onlineTitle")}</h3>
          <p>
            <button type="button" className={"btn " + (online ? "" : "btn-ghost")} onClick={toggleOnline} style={{ minWidth: 160 }}>
              {online ? "● ONLINE" : "○ OFFLINE"}
            </button>
          </p>
          <p>{online ? td("drv.dash.onlineText") : td("drv.dash.offlineText")}</p>
          <p><Link href="/driver/dokumen">{td("drv.dash.checkDocs")}</Link></p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>{td("drv.dash.gpsTitle")}</h3>
          {gps ? (
            <>
              <p>{gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}</p>
              {gps.bearing != null && <p>{td("drv.dash.gpsBearing", { deg: Math.round(gps.bearing) })}</p>}
              <p><FreshnessBadge updatedAt={gps.updated_at} serverFreshness={gps.freshness} /></p>
            </>
          ) : (
            <p>{td("drv.dash.gpsNone")}</p>
          )}
          {gpsError && <p>{gpsError}</p>}
          <button type="button" className="btn btn-ghost" onClick={refreshGps}>{td("drv.dash.refreshGps")}</button>
          {tripActive && (
            <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{td("drv.dash.gpsAuto")}</p>
          )}
        </div>
      </div>

      <h2>{td("drv.dash.activeTitle")}</h2>
      {!activeOrder && <p>{td("drv.dash.noActive")}</p>}
      {activeOrder && (
        <div className="card">
          <p><strong>{activeOrder.service_type || ""} · {activeOrder.variant || ""}</strong> — {statusLabel(activeOrder.status, lang)}</p>
          <p>{activeOrder.pickup_address || ""} → {activeOrder.destination_address || ""}</p>
          <p>{td("drv.dash.fareTotal")} {activeOrder.total_fare != null ? rupiah(activeOrder.total_fare) : "—"} · {td("drv.dash.payBy")} {activeOrder.payment_method || "—"}</p>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {activeOrder.status === "ASSIGNED" && <button className="btn" onClick={() => updateOrderStatus("ARRIVED")}>{td("drv.dash.arrived")}</button>}
            {activeOrder.status === "ARRIVED" && <button className="btn" disabled={startLocked} style={startLocked ? { opacity: 0.5 } : undefined} onClick={() => updateOrderStatus("IN_TRIP")}>{td("drv.dash.startTrip")}</button>}
            {activeOrder.status === "IN_TRIP" && <button className="btn" disabled={completeLocked} style={completeLocked ? { opacity: 0.5 } : undefined} onClick={() => updateOrderStatus("COMPLETED")}>{td("drv.dash.completeTrip")}</button>}
          </div>
          {startLocked && <p style={{ margin: "0.5rem 0 0", fontSize: "0.9rem" }}>{td("drv.dash.photoNeedPickup")}</p>}
          {completeLocked && <p style={{ margin: "0.5rem 0 0", fontSize: "0.9rem" }}>{td("drv.dash.photoNeedDelivery")}</p>}
          {activeNeedsPhotos && <OrderPhotoBox order={activeOrder} onUploaded={() => loadAll(driver.id)} td={td} />}
          {["ASSIGNED", "ARRIVED", "IN_TRIP"].includes((activeOrder.status || "").toUpperCase()) && (
            <div style={{ marginTop: "1rem" }}>
              <OrderChat orderId={activeOrder.id} role="driver" />
            </div>
          )}
        </div>
      )}

      <h2>{td("drv.dash.earningsTitle")}</h2>
      <div className="card">
        {earnings ? (
          <>
            <p style={{ fontSize: "1.6rem", fontWeight: 800, margin: "0.25rem 0" }}>{rupiah(earnings.balance_payable ?? 0)}</p>
            <p>{td("drv.dash.balanceNote")}</p>
            <p>{td("drv.dash.today")}: <strong>{rupiah(earnings.earned_today ?? 0)}</strong> · {(earnings.trips_today ?? 0) === 1 ? td("drv.dash.tripOne", { n: earnings.trips_today ?? 0 }) : td("drv.dash.tripMany", { n: earnings.trips_today ?? 0 })} · {td("drv.dash.thisMonth")}: <strong>{rupiah(earnings.earned_this_month ?? 0)}</strong> · {td("drv.dash.total")}: <strong>{rupiah(earnings.total_earned ?? 0)}</strong> ({(earnings.trips_paid ?? 0) === 1 ? td("drv.dash.paidOne", { n: earnings.trips_paid ?? 0 }) : td("drv.dash.paidMany", { n: earnings.trips_paid ?? 0 })})</p>
            {(earnings.refunded ?? 0) > 0 && <p>{td("drv.dash.refunded", { amount: rupiah(earnings.refunded) })}</p>}
            <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{earnings.payout_note || td("drv.dash.payoutDefault")}</p>
            {Array.isArray(earnings.entries) && earnings.entries.length > 0 && (
              <>
                <h3 style={{ marginBottom: "0.25rem" }}>{td("drv.dash.recentTitle")}</h3>
                {earnings.entries.slice(0, 5).map((e) => (
                  <p key={e.id} style={{ fontSize: "0.9rem", margin: "0.25rem 0" }}>
                    {formatDateTime(e.created_at, lang)} · {e.description || e.ref_type || ""} ·{" "}
                    <span style={{ color: e.amount >= 0 ? "#0a7d3b" : "#c0392b" }}>
                      {e.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(e.amount))}
                    </span>
                  </p>
                ))}
              </>
            )}
            {(!earnings.entries || earnings.entries.length === 0) && (
              <p>{td("drv.dash.noEarnings")}</p>
            )}
          </>
        ) : (
          <>
            <p>{earningsError && earningsError !== "unavailable" ? td("drv.dash.earningsErr", { error: earningsError }) : td("drv.dash.earningsDown")}</p>
            <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{td("drv.dash.earningsNote")}</p>
          </>
        )}
      </div>

      <h2>{td("drv.dash.tripsTitle")}</h2>
      {trips.length === 0 && <p>{td("drv.dash.noTrips")}</p>}
      {trips.slice(0, 20).map((t) => (
        <div className="card" key={t.id}>
          <p><strong>{t.service_type || ""} · {t.variant || ""}</strong> — {statusLabel(t.status, lang)}</p>
          <p>{t.pickup_address || ""} → {t.destination_address || ""}</p>
          <p>{formatDateTime(t.updated_at || t.created_at, lang)} · {t.total_fare != null ? rupiah(t.total_fare) : ""}</p>
        </div>
      ))}
    </>
  );
}
