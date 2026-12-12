"use client";

import { useEffect, useRef } from "react";
import { apiFetch, driverHeaders } from "../lib/tinulung-api";
import { readPosition } from "../lib/tinulung-geolocation";
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_SEND_AFTER_SECONDS,
  HEARTBEAT_FAIL_WARN_AFTER,
  gpsAgeSeconds,
  presenceState,
} from "../lib/tinulung-driver-presence";

// Heartbeat lokasi driver saat ONLINE (klaster C poin 4, 12 Des 2026).
//
// Penyelarasan kesegaran GPS: tick tiap 10 detik, POST lokasi bila
// lokasi terakhir di server sudah >10 detik — jendela dispatch 45
// detik (tinulung-driver-presence.js) jadi selalu terpenuhi selama
// dashboard terbuka dan izin lokasi hidup. Saat trip aktif, loop 10
// detik dashboard yang mengirim; tick ini membaca GET dulu dan diam
// bila lokasi masih segar, jadi tidak ada kiriman ganda. Beban per
// driver online ±6 GET + ±4 POST/menit (driver masih sedikit).
//
// Status online tidak berbohong: tiap tick melaporkan ke dashboard
// lewat onStatus(state):
//  - "ok"           lokasi segar / memang offline.
//  - "stale"        masih ONLINE di server tapi lokasi melewati
//                   jendela dispatch (GPS mati/ditolak) — dashboard
//                   menampilkan peringatan lokasi basi.
//  - "failing"      heartbeat gagal >=3x berturut-turut (jaringan/
//                   server) — dashboard menandai status bermasalah.
//  - "auto_offline" server menandai driver offline karena GPS
//                   berhenti >150 detik padahal UI mengira ONLINE —
//                   dashboard mengaku offline; driver bisa ONLINE lagi
//                   dengan tombol power.
// Tab tersembunyi: tick dilewati (timer browser juga ditahan); bila
// lama, server auto-offline dan tick berikutnya saat tab terlihat
// lagi melaporkan "auto_offline".
export default function DriverOnlineHeartbeat({ driverId, expectedOnline = false, onStatus = null, onLocation = null }) {
  const sendingRef = useRef(false);
  const failCountRef = useRef(0);
  const expectedOnlineRef = useRef(expectedOnline);
  expectedOnlineRef.current = expectedOnline;
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const onLocationRef = useRef(onLocation);
  onLocationRef.current = onLocation;

  useEffect(() => {
    if (!driverId) return undefined;
    let cancelled = false;

    function report(state) {
      if (!cancelled) onStatusRef.current?.(state);
    }

    // Pembacaan GPS yang sama dengan tombol power: posisi cache
    // ≤60 detik diterima dulu, lalu akurasi tinggi — heartbeat di
    // halaman Dokumen tidak gagal hanya karena GPS dingin sesaat.
    async function readGeolocation() {
      const { pos } = await readPosition();
      return pos || null;
    }

    let tickCount = 0;
    async function tick() {
      // Guard SELURUH tick (bukan hanya POST): pembacaan GPS bisa
      // 20 detik, tick 10 detik berikutnya tidak boleh menumpuk
      // pembacaan/kiriman bersamaan (bug video 12 Des 2026).
      if (cancelled || sendingRef.current) return;
      // OFFLINE (tidak diharapkan online): cukup cek 1x/menit untuk
      // menangkap status server yang berubah dari perangkat lain —
      // sebelumnya GET lokasi 6x/menit selamanya walau OFFLINE
      // (performa 12 Des 2026). Begitu expectedOnline menyala, tick
      // berikutnya langsung jalan penuh lagi (watchdog tetap rapat).
      tickCount += 1;
      if (!expectedOnlineRef.current && tickCount % 6 !== 1) return;
      if (typeof document !== "undefined" && document.hidden) return;
      sendingRef.current = true;
      try {
        await tickInner();
      } finally {
        sendingRef.current = false;
      }
    }

    async function tickInner() {
      let current = null;
      try {
        const r = await apiFetch(`/drivers/${driverId}/location`, { headers: driverHeaders() });
        if (!r.ok) throw new Error("location-get-failed");
        current = r.data || {};
      } catch {
        failCountRef.current += 1;
        if (expectedOnlineRef.current && failCountRef.current >= HEARTBEAT_FAIL_WARN_AFTER) {
          report("failing");
        }
        return;
      }
      failCountRef.current = 0;
      // Titik biru Beranda mengikuti posisi server terbaru.
      if (current.last_lat != null && current.last_lng != null) {
        onLocationRef.current?.({ lat: Number(current.last_lat), lng: Number(current.last_lng), accuracy: null, updated_at: current.last_location_at || null });
      }
      const state = presenceState({
        expectedOnline: expectedOnlineRef.current,
        serverOnline: current.is_online === true,
        lastLocationAt: current.last_location_at,
      });
      if (state === "auto_offline") {
        report("auto_offline");
        return;
      }
      if (current.is_online !== true) {
        report("ok");
        return;
      }
      const ageSeconds = gpsAgeSeconds(current.last_location_at) ?? Infinity;
      if (ageSeconds <= HEARTBEAT_SEND_AFTER_SECONDS) {
        report(state); // "ok" — masih segar (mis. loop trip 10 detik)
        return;
      }
      const pos = await readGeolocation();
      if (cancelled) return;
      if (!pos) {
        // GPS tidak bisa dibaca: laporkan apa adanya (stale bila
        // sudah melewati jendela dispatch).
        report(state);
        return;
      }
      try {
        const r = await apiFetch(`/drivers/${driverId}/location`, {
          method: "POST",
          headers: driverHeaders(),
          body: { lat: pos.coords.latitude, lng: pos.coords.longitude, bearing: null, is_online: true },
        });
        if (!r.ok) throw new Error("location-post-failed");
        onLocationRef.current?.({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null, updated_at: new Date().toISOString() });
        failCountRef.current = 0;
        report("ok");
      } catch {
        failCountRef.current += 1;
        if (failCountRef.current >= HEARTBEAT_FAIL_WARN_AFTER) report("failing");
        else report(state);
      }
    }

    tick();
    const timer = setInterval(tick, HEARTBEAT_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [driverId]);

  return null;
}
