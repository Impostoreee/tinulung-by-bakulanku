"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { rupiah } from "../../lib/fares";
import {
  apiFetch, getDriverSession, setDriverSession,
  statusLabel, formatDateTime, driverHeaders,
} from "../../lib/tinulung-api";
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
export default function DriverDashboard() {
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
    if (!pos) { setGpsError("Lokasi tidak bisa dibaca — izinkan akses lokasi di browser."); return; }
    const r = await postLocation(pos.coords.latitude, pos.coords.longitude, online, bearingFromFix(pos));
    if (!r.ok) setMsg("Lokasi terbaca, tapi belum terkirim — layanan lokasi belum aktif.");
  }

  async function toggleOnline() {
    if (!driver?.id) return;
    const next = !online;
    setGpsError("");
    const pos = await readGeolocation();
    if (!pos) {
      setMsg("Status ONLINE butuh lokasi GPS — izinkan akses lokasi di browser, lalu coba lagi.");
      return;
    }
    const r = await postLocation(pos.coords.latitude, pos.coords.longitude, next, bearingFromFix(pos));
    if (!r.ok) {
      setMsg(r.error === "unavailable"
        ? "Status ONLINE belum bisa diubah — layanan driver belum aktif."
        : `Gagal mengubah status: ${r.error}`);
      return;
    }
    setOnline(next);
    setMsg(next ? "Kamu ONLINE — siap menerima order." : "Kamu OFFLINE — order tidak akan masuk.");
  }

  async function updateOrderStatus(nextStatus) {
    if (!activeOrder?.id) return;
    const r = await apiFetch(`/orders/${activeOrder.id}`, {
      method: "PATCH",
      headers: driverHeaders(),
      body: { to_status: nextStatus, version: activeOrder.version },
    });
    if (r.ok) {
      setMsg(`Status order diubah: ${statusLabel(nextStatus)}.`);
      loadAll(driver.id);
    } else {
      setMsg(r.error === "unavailable" ? "Status order belum bisa diubah — layanan order belum aktif." : `Gagal: ${r.error}`);
    }
  }

  if (!driver) {
    return (
      <>
        <h1>Dashboard driver</h1>
        <p className="lead">Masukkan ID driver kamu untuk masuk ke dashboard.</p>
        <form onSubmit={saveDriverId} className="card" style={{ maxWidth: 480 }}>
          <div className="field"><label>ID driver</label><input value={driverIdInput} onChange={(e) => setDriverIdInput(e.target.value)} placeholder="ID dari pendaftaran" /></div>
          <button className="btn" type="submit">Masuk dashboard</button>
        </form>
        <p>Belum daftar? <Link href="/driver/daftar">Daftar jadi driver</Link> · <Link href="/driver/dokumen">Dokumen</Link></p>
      </>
    );
  }

  return (
    <>
      <h1>Dashboard driver</h1>
      <p className="lead">ID: {driver.id}{driver.name ? ` · ${driver.name}` : ""}</p>
      {profile && (profile.vehicle_brand || profile.vehicle_plate) && (
        <p className="lead">
          Kendaraan: {profile.vehicle_brand || "—"}
          {profile.vehicle_plate ? ` · Plat ${profile.vehicle_plate}` : ""}
          {profile.vehicle_category === "comfort" ? " · Motor besar (Comfort)" : ""}
        </p>
      )}
      {msg && <p>{msg}</p>}
      {loading && <p>Memuat dashboard…</p>}
      {apiDown && <p className="sheet-hint">Dashboard belum tersambung — layanan driver belum aktif. Data di bawah ini akan muncul begitu layanan berjalan.</p>}

      <DriverOfferCard onRespond={() => loadAll(driver.id)} />

      <div className="grid grid-2">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Status narik</h3>
          <p>
            <button type="button" className={"btn " + (online ? "" : "btn-ghost")} onClick={toggleOnline} style={{ minWidth: 160 }}>
              {online ? "● ONLINE" : "○ OFFLINE"}
            </button>
          </p>
          <p>{online ? "Kamu sedang ONLINE dan bisa menerima order." : "Kamu OFFLINE — nyalakan untuk menerima order. Mengubah status butuh lokasi GPS."}</p>
          <p><Link href="/driver/dokumen">Periksa dokumen →</Link></p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Lokasi GPS terakhir</h3>
          {gps ? (
            <>
              <p>{gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}</p>
              {gps.bearing != null && <p>Arah: {Math.round(gps.bearing)}° (0° = utara)</p>}
              <p><FreshnessBadge updatedAt={gps.updated_at} serverFreshness={gps.freshness} /></p>
            </>
          ) : (
            <p>Lokasi belum tersedia.</p>
          )}
          {gpsError && <p>{gpsError}</p>}
          <button type="button" className="btn btn-ghost" onClick={refreshGps}>Perbarui lokasi saya</button>
          {tripActive && (
            <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>Lokasi dikirim otomatis tiap 10 detik selama trip aktif — pelanggan melihat posisimu langsung di peta.</p>
          )}
        </div>
      </div>

      <h2>Order aktif</h2>
      {!activeOrder && <p>Tidak ada order aktif saat ini.</p>}
      {activeOrder && (
        <div className="card">
          <p><strong>{activeOrder.service_type || ""} · {activeOrder.variant || ""}</strong> — {statusLabel(activeOrder.status)}</p>
          <p>{activeOrder.pickup_address || ""} → {activeOrder.destination_address || ""}</p>
          <p>Total {activeOrder.total_fare != null ? rupiah(activeOrder.total_fare) : "—"} · Bayar {activeOrder.payment_method || "—"}</p>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {activeOrder.status === "ASSIGNED" && <button className="btn" onClick={() => updateOrderStatus("ARRIVED")}>Saya sudah tiba</button>}
            {activeOrder.status === "ARRIVED" && <button className="btn" onClick={() => updateOrderStatus("IN_TRIP")}>Mulai perjalanan</button>}
            {activeOrder.status === "IN_TRIP" && <button className="btn" onClick={() => updateOrderStatus("COMPLETED")}>Selesaikan perjalanan</button>}
          </div>
          {["ASSIGNED", "ARRIVED", "IN_TRIP"].includes((activeOrder.status || "").toUpperCase()) && (
            <div style={{ marginTop: "1rem" }}>
              <OrderChat orderId={activeOrder.id} role="driver" />
            </div>
          )}
        </div>
      )}

      <h2>Pendapatan (dari ledger)</h2>
      <div className="card">
        {earnings ? (
          <>
            <p style={{ fontSize: "1.6rem", fontWeight: 800, margin: "0.25rem 0" }}>{rupiah(earnings.balance_payable ?? 0)}</p>
            <p>Saldo hak driver yang tercatat (belum ditarik).</p>
            <p>Hari ini: <strong>{rupiah(earnings.earned_today ?? 0)}</strong> · {earnings.trips_today ?? 0} trip · Bulan ini: <strong>{rupiah(earnings.earned_this_month ?? 0)}</strong> · Total: <strong>{rupiah(earnings.total_earned ?? 0)}</strong> ({earnings.trips_paid ?? 0} trip dibayar)</p>
            {(earnings.refunded ?? 0) > 0 && <p>Dipotong karena refund pembatalan: {rupiah(earnings.refunded)}.</p>}
            <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>{earnings.payout_note || "Penarikan pendapatan belum tersedia — angka di atas adalah catatan ledger, bukan uang yang sudah ditransfer."}</p>
            {Array.isArray(earnings.entries) && earnings.entries.length > 0 && (
              <>
                <h3 style={{ marginBottom: "0.25rem" }}>Mutasi terakhir</h3>
                {earnings.entries.slice(0, 5).map((e) => (
                  <p key={e.id} style={{ fontSize: "0.9rem", margin: "0.25rem 0" }}>
                    {formatDateTime(e.created_at)} · {e.description || e.ref_type || ""} ·{" "}
                    <span style={{ color: e.amount >= 0 ? "#0a7d3b" : "#c0392b" }}>
                      {e.amount >= 0 ? "+" : "−"}{rupiah(Math.abs(e.amount))}
                    </span>
                  </p>
                ))}
              </>
            )}
            {(!earnings.entries || earnings.entries.length === 0) && (
              <p>Belum ada pendapatan — mutasi akan muncul di sini setelah trip selesai dan dibayar dari Saldo.</p>
            )}
          </>
        ) : (
          <>
            <p>Data pendapatan dari ledger belum bisa dibaca{earningsError && earningsError !== "unavailable" ? `: ${earningsError}` : " — layanan pendapatan belum aktif"}. Bagian ini akan menampilkan total pendapatanmu begitu layanan berjalan.</p>
            <p style={{ fontSize: "0.85rem", color: "#5b6b8c" }}>Pendapatan dihitung dari catatan ledger, bukan dari saldo yang bisa diubah manual.</p>
          </>
        )}
      </div>

      <h2>Riwayat trip</h2>
      {trips.length === 0 && <p>Belum ada trip selesai.</p>}
      {trips.slice(0, 20).map((t) => (
        <div className="card" key={t.id}>
          <p><strong>{t.service_type || ""} · {t.variant || ""}</strong> — {statusLabel(t.status)}</p>
          <p>{t.pickup_address || ""} → {t.destination_address || ""}</p>
          <p>{formatDateTime(t.updated_at || t.created_at)} · {t.total_fare != null ? rupiah(t.total_fare) : ""}</p>
        </div>
      ))}
    </>
  );
}
