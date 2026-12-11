"use client";

import { useEffect, useRef } from "react";
import { apiFetch, driverHeaders } from "../lib/tinulung-api";

// Heartbeat lokasi driver saat ONLINE tanpa trip (11 Des 2026).
//
// Masalah: dashboard driver hanya mengirim lokasi tiap 10 detik selama
// trip aktif — saat ONLINE tanpa trip, lokasi hanya terkirim saat tombol
// ONLINE / "Perbarui lokasi saya" ditekan manual. Akibatnya ikon driver
// online di peta pelanggan hilang setelah jendela kesegaran 5 menit
// (endpoint /drivers/online hanya menampilkan lokasi < 5 menit).
//
// Komponen ini mengirim lokasi tiap 30 detik selama driver ONLINE,
// termasuk tanpa trip aktif. Supaya tidak ganda dengan pengiriman 10
// detik saat trip aktif, tiap tick membaca dulu GET /drivers/[id]/location:
// hanya kirim bila lokasi terakhir sudah lebih dari 25 detik — saat trip
// aktif, lokasi selalu segar (< 10 detik) sehingga tick ini diam saja.
// Tidak mengubah jendela kesegaran 5 menit di endpoint online.
//
// PASANG (1 baris, di dashboard driver — file itu sedang dikerjakan
// room Driver, jadi pemasangan menunggu file itu bebas):
//   <DriverOnlineHeartbeat driverId={driver.id} />
// Tidak ada UI (return null). Butuh izin lokasi browser + dashboard
// tetap terbuka; bila tab disembunyikan, tick dilewati.
export default function DriverOnlineHeartbeat({ driverId }) {
  const sendingRef = useRef(false);

  useEffect(() => {
    if (!driverId) return undefined;
    let cancelled = false;

    function readGeolocation() {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        return Promise.resolve(null);
      }
      return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { timeout: 8000 });
      });
    }

    async function tick() {
      if (cancelled || sendingRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      let current = null;
      try {
        const r = await apiFetch(`/drivers/${driverId}/location`, { headers: driverHeaders() });
        if (!r.ok) return;
        current = r.data || {};
      } catch {
        return;
      }
      if (current.is_online !== true) return;
      const lastAt = current.last_location_at ? new Date(current.last_location_at).getTime() : 0;
      const ageSeconds = lastAt > 0 ? (Date.now() - lastAt) / 1000 : Infinity;
      if (ageSeconds <= 25) return; // masih segar (mis. loop 10 detik saat trip) — diam
      const pos = await readGeolocation();
      if (cancelled || !pos) return;
      sendingRef.current = true;
      try {
        await apiFetch(`/drivers/${driverId}/location`, {
          method: "POST",
          headers: driverHeaders(),
          body: { lat: pos.coords.latitude, lng: pos.coords.longitude, bearing: null, is_online: true },
        });
      } catch {
        // Gagal kirim — tick berikutnya mencoba lagi.
      } finally {
        sendingRef.current = false;
      }
    }

    const timer = setInterval(tick, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [driverId]);

  return null;
}
