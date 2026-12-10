"use client";
// Hook realtime Tinulung — WebSocket (Pusher Channels) dengan fallback
// polling cerdas (GET /api/tinulung/orders/[id]/events?since=).
//
// KENAPA PUSHER, BUKAN SERVER WEBSOCKET SENDIRI:
//   Aplikasi Next.js jalan di Vercel (serverless): tidak ada proses
//   panjang yang bisa memegang koneksi WebSocket. Jadi koneksi WebSocket
//   sungguhan (wss) dibuka browser ke Pusher; server Next.js hanya
//   menandatangani langganan channel privat dan menerbitkan event lewat
//   Pusher REST API (lihat app/lib/tinulung-realtime.js).
//   Bila Pusher belum dikonfigurasi, hook otomatis memakai polling ke
//   /events — tanpa klaim "live" palsu.
//
// Channel: `private-order-<orderId>`; event: chat:message, order:status,
// location:update. Payload event SAMA PERSIS baik lewat WS maupun
// polling, jadi pemanggil cukup pasang tiga callback ini.
//   onChatMessage(message) — baris pesan (kolom message, sender_role, ...)
//   onOrderStatus({ status, version, updated_at })
//   onLocation({ lat, lng, updated_at, freshness, gps_age_seconds })
// Kembalian: { transport, connected, realtimeAvailable }
//   transport: "off" | "connecting" | "websocket" | "polling".
//
// Autentikasi socket: pusher-js memakai authorizer kustom yang POST ke
// /api/tinulung/realtime/auth dengan credentials:include — cookie sesi
// httpOnly ikut terkirim; server menolak (401/403) bila sesi tidak sah
// atau pemohon bukan pihak order itu. Bila 401 karena access habis,
// dicoba refresh sekali lalu otorisasi diulang.
// pusher-js dimuat dari CDN resmi (js.pusher.com) secara malas — pola
// yang sama seperti Google Maps di DriverTracker; tanpa dependensi npm baru.
import { useEffect, useRef, useState } from "react";
import { apiFetch, CHAT_POLL_MS } from "./tinulung-api";

const PUSHER_CDN = "https://js.pusher.com/8.4.0/pusher.min.js";
const WS_CONNECT_TIMEOUT_MS = 8000;
const MAX_SEEN_EVENT_IDS = 200;

let pusherScriptPromise = null;

function loadPusherJs() {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.Pusher) return Promise.resolve(window.Pusher);
  if (pusherScriptPromise) return pusherScriptPromise;
  pusherScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = PUSHER_CDN;
    script.async = true;
    script.onload = () =>
      window.Pusher ? resolve(window.Pusher) : reject(new Error("Pusher gagal dimuat"));
    script.onerror = () => reject(new Error("Pusher gagal dimuat"));
    document.head.appendChild(script);
  });
  return pusherScriptPromise;
}

// POST otorisasi channel; 401 -> refresh sesi sekali -> ulang.
async function authorizeChannel(socketId, channelName, refreshedRef) {
  const doPost = async () => {
    const res = await fetch("/api/tinulung/realtime/auth", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ socket_id: socketId, channel_name: channelName }),
    });
    return res;
  };
  let res = await doPost();
  if (res.status === 401 && !refreshedRef.current) {
    refreshedRef.current = true;
    try {
      await fetch("/api/tinulung/auth/refresh", { method: "POST", credentials: "include" });
    } catch {
      /* refresh gagal -> kembalikan 401 awal */
    }
    res = await doPost();
  }
  if (!res.ok) {
    const err = new Error(`Otorisasi channel gagal (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function maxIso(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return b > a ? b : a;
}

function isFiniteCoord(v) {
  return Number.isFinite(Number(v));
}

export function useTinulungRealtime({
  orderId,
  enabled = true,
  onChatMessage,
  onOrderStatus,
  onLocation,
  pollIntervalMs = CHAT_POLL_MS,
}) {
  const [transport, setTransport] = useState("off");
  const [connected, setConnected] = useState(false);
  const [realtimeAvailable, setRealtimeAvailable] = useState(false);
  const callbacksRef = useRef({});
  callbacksRef.current = { onChatMessage, onOrderStatus, onLocation };
  const seenRef = useRef(new Set());
  const cursorRef = useRef(null); // ISO event terakhir yang sudah diproses
  const lastLocationAtRef = useRef(null);
  const lastStatusRef = useRef(null);
  const connectedRef = useRef(false);

  // Satu event (bentuk sama dari WS maupun polling) -> callback yang pas.
  // Lokasi/status yang sama tidak diteruskan dua kali (dedupe updated_at).
  function dispatchEvent(ev) {
    if (!ev || typeof ev !== "object") return;
    const cb = callbacksRef.current;
    if (ev.event === "chat:message" && ev.message) {
      if (ev.at) cursorRef.current = maxIso(cursorRef.current, ev.at);
      cb.onChatMessage?.(ev.message);
    } else if (ev.event === "order:status" && ev.status) {
      if (ev.at) cursorRef.current = maxIso(cursorRef.current, ev.at);
      if (ev.status !== lastStatusRef.current) {
        lastStatusRef.current = ev.status;
        cb.onOrderStatus?.({
          status: ev.status,
          version: ev.version ?? null,
          updated_at: ev.updated_at ?? ev.at ?? null,
        });
      }
    } else if (ev.event === "location:update" && ev.location) {
      const loc = ev.location;
      if (ev.at) cursorRef.current = maxIso(cursorRef.current, ev.at);
      if (loc.updated_at) {
        if (loc.updated_at === lastLocationAtRef.current) return;
        lastLocationAtRef.current = loc.updated_at;
      }
      if (isFiniteCoord(loc.lat) && isFiniteCoord(loc.lng)) {
        cb.onLocation?.({
          lat: Number(loc.lat),
          lng: Number(loc.lng),
          bearing: Number.isFinite(Number(loc.bearing)) ? Number(loc.bearing) : null,
          updated_at: loc.updated_at ?? null,
          freshness: loc.freshness ?? null,
          gps_age_seconds: loc.gps_age_seconds ?? null,
        });
      }
    }
  }

  // Polling cerdas: hanya event sejak cursor terakhir; snapshot
  // status + driver_location di respons dipakai sebagai catch-up bila
  // outbox belum ada / event terlewat (dedupe oleh ref di atas).
  async function pollOnce() {
    if (!orderId) return;
    const since = cursorRef.current ? `?since=${encodeURIComponent(cursorRef.current)}` : "";
    const r = await apiFetch(`/orders/${orderId}/events${since}`);
    if (!r.ok) return;
    const list = Array.isArray(r.data?.events) ? r.data.events : [];
    for (const ev of list) {
      if (ev.id) {
        if (seenRef.current.has(ev.id)) continue;
        seenRef.current.add(ev.id);
        if (seenRef.current.size > MAX_SEEN_EVENT_IDS) {
          seenRef.current.delete(seenRef.current.values().next().value);
        }
      }
      if (ev.created_at) cursorRef.current = maxIso(cursorRef.current, ev.created_at);
      dispatchEvent(ev);
    }
    const cb = callbacksRef.current;
    const dl = r.data?.driver_location;
    if (
      dl &&
      isFiniteCoord(dl.lat) &&
      isFiniteCoord(dl.lng) &&
      dl.updated_at &&
      dl.updated_at !== lastLocationAtRef.current
    ) {
      lastLocationAtRef.current = dl.updated_at;
      cb.onLocation?.({
        lat: Number(dl.lat),
        lng: Number(dl.lng),
        bearing: Number.isFinite(Number(dl.bearing)) ? Number(dl.bearing) : null,
        updated_at: dl.updated_at,
        freshness: dl.freshness ?? null,
        gps_age_seconds: dl.gps_age_seconds ?? null,
      });
    }
    if (r.data?.status && r.data.status !== lastStatusRef.current) {
      lastStatusRef.current = r.data.status;
      cb.onOrderStatus?.({
        status: r.data.status,
        version: r.data?.version ?? null,
        updated_at: r.data?.updated_at ?? null,
      });
    }
  }

  useEffect(() => {
    if (!orderId || !enabled) {
      setTransport("off");
      setConnected(false);
      connectedRef.current = false;
      return;
    }
    let cancelled = false;
    let pusher = null;
    let channel = null;
    let pollTimer = null;
    let watchdog = null;
    let polling = false;
    const refreshedRef = { current: false };

    function startPolling() {
      if (cancelled || polling) return;
      polling = true;
      setTransport("polling");
      setConnected(false);
      connectedRef.current = false;
      pollOnce();
      pollTimer = setInterval(pollOnce, pollIntervalMs);
    }
    function stopPolling() {
      polling = false;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    async function setup() {
      setTransport("connecting");
      const cfg = await apiFetch("/realtime/config");
      if (cancelled) return;
      setRealtimeAvailable(Boolean(cfg.ok && cfg.data?.enabled));
      const pusherCfg = cfg.ok ? cfg.data?.pusher : null;
      if (!pusherCfg?.key) {
        startPolling();
        return;
      }
      let PusherLib;
      try {
        PusherLib = await loadPusherJs();
      } catch {
        if (!cancelled) startPolling();
        return;
      }
      if (cancelled) return;
      try {
        pusher = new PusherLib(pusherCfg.key, {
          cluster: pusherCfg.cluster || "ap1",
          forceTLS: true,
          authorizer: (ch) => ({
            authorize: (socketId, callback) => {
              authorizeChannel(socketId, ch.name, refreshedRef)
                .then((data) => callback(false, data))
                .catch((err) => callback(true, err));
            },
          }),
        });
      } catch {
        if (!cancelled) startPolling();
        return;
      }
      channel = pusher.subscribe(`private-order-${orderId}`);
      channel.bind("pusher:subscription_succeeded", () => {
        if (cancelled) return;
        stopPolling();
        setTransport("websocket");
        setConnected(true);
        connectedRef.current = true;
        pollOnce(); // kejar event yang terlewat selama connect
      });
      channel.bind("pusher:subscription_error", () => {
        if (!cancelled) startPolling();
      });
      channel.bind("chat:message", (data) => {
        if (!cancelled) dispatchEvent({ event: "chat:message", ...(data || {}) });
      });
      channel.bind("order:status", (data) => {
        if (!cancelled) dispatchEvent({ event: "order:status", ...(data || {}) });
      });
      channel.bind("location:update", (data) => {
        if (!cancelled) dispatchEvent({ event: "location:update", ...(data || {}) });
      });
      pusher.connection.bind("disconnected", () => {
        if (!cancelled) {
          setConnected(false);
          connectedRef.current = false;
          startPolling();
        }
      });
      // Bila WS tidak tersambung dalam 8 detik, polling dulu — WS yang
      // berhasil connect belakangan tetap mengambil alih (subscription
      // succeeded menghentikan polling).
      watchdog = setTimeout(() => {
        if (!cancelled && !connectedRef.current) startPolling();
      }, WS_CONNECT_TIMEOUT_MS);
    }
    setup();
    return () => {
      cancelled = true;
      stopPolling();
      if (watchdog) clearTimeout(watchdog);
      try {
        if (channel) channel.unbind_all();
      } catch {
        /* abaikan */
      }
      try {
        if (pusher) pusher.disconnect();
      } catch {
        /* abaikan */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, enabled, pollIntervalMs]);

  return { transport, connected, realtimeAvailable };
}
