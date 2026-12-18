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
// yang sama seperti MapLibre di DriverTracker; tanpa dependensi npm baru.
//
// SATU KONEKSI PER ORDER (inspeksi 11 Des 2026 temuan 15): beberapa
// komponen di layar yang sama (peta trip DriverTracker + OrderChat)
// sama-sama memakai hook ini untuk order yang sama — dulu masing-masing
// membuka koneksi Pusher / polling sendiri. Kini koneksi dibagi lewat
// registry per orderId dengan refcount: pelanggan pertama membuka
// koneksi, pelanggan berikutnya menumpang, koneksi ditutup saat
// pelanggan terakhir lepas. Interval polling = yang tercepat di antara
// pelanggan. API hook tidak berubah untuk pemanggil.
import { useEffect, useRef, useState } from "react";
import { apiFetch, CHAT_POLL_MS } from "./tinulung-api";
import { refreshSessionShared } from "./session-refresh";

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
    // Refresh bersama dengan apiFetch: rotasi server atomik,
    // refresh sendiri-sendiri bisa saling mengalahkan.
    await refreshSessionShared();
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

// --- Registry koneksi bersama per order ---
const sharedConnections = new Map();

function broadcastState(conn) {
  for (const sub of conn.subscribers) {
    sub.setTransport(conn.transport);
    sub.setConnected(conn.connected);
    sub.setRealtimeAvailable(conn.realtimeAvailable);
  }
}

function setConnState(conn, patch) {
  Object.assign(conn, patch);
  broadcastState(conn);
}

// Satu event (bentuk sama dari WS maupun polling) -> callback semua
// pelanggan yang pas. Lokasi/status yang sama tidak diteruskan dua
// kali (dedupe updated_at / status terakhir per koneksi).
function dispatchEvent(conn, ev) {
  if (!ev || typeof ev !== "object") return;
  const subs = [...conn.subscribers];
  if (ev.event === "chat:message" && ev.message) {
    if (ev.at) conn.cursor = maxIso(conn.cursor, ev.at);
    for (const sub of subs) sub.callbacksRef.current.onChatMessage?.(ev.message);
  } else if (ev.event === "order:status" && ev.status) {
    if (ev.at) conn.cursor = maxIso(conn.cursor, ev.at);
    if (ev.status !== conn.lastStatus) {
      conn.lastStatus = ev.status;
      for (const sub of subs) {
        sub.callbacksRef.current.onOrderStatus?.({
          status: ev.status,
          version: ev.version ?? null,
          updated_at: ev.updated_at ?? ev.at ?? null,
        });
      }
    }
  } else if (ev.event === "location:update" && ev.location) {
    const loc = ev.location;
    if (ev.at) conn.cursor = maxIso(conn.cursor, ev.at);
    if (loc.updated_at) {
      if (loc.updated_at === conn.lastLocationAt) return;
      conn.lastLocationAt = loc.updated_at;
    }
    if (isFiniteCoord(loc.lat) && isFiniteCoord(loc.lng)) {
      const payload = {
        lat: Number(loc.lat),
        lng: Number(loc.lng),
        bearing: Number.isFinite(Number(loc.bearing)) ? Number(loc.bearing) : null,
        updated_at: loc.updated_at ?? null,
        freshness: loc.freshness ?? null,
        gps_age_seconds: loc.gps_age_seconds ?? null,
      };
      for (const sub of subs) sub.callbacksRef.current.onLocation?.(payload);
    }
  }
}

// Polling cerdas: hanya event sejak cursor terakhir; snapshot
// status + driver_location di respons dipakai sebagai catch-up bila
// outbox belum ada / event terlewat (dedupe oleh state koneksi).
async function pollOnce(conn) {
  if (conn.closed || conn.pollInFlight) return;
  // Tab tersembunyi: jangan polling (performa 12 Des 2026);
  // startPolling memanggil lagi begitu tab terlihat.
  if (typeof document !== "undefined" && document.hidden) return;
  conn.pollInFlight = true;
  try {
    await pollOnceInner(conn);
  } finally {
    conn.pollInFlight = false;
  }
}

async function pollOnceInner(conn) {
  if (conn.closed) return;
  const since = conn.cursor ? `?since=${encodeURIComponent(conn.cursor)}` : "";
  const r = await apiFetch(`/orders/${conn.orderId}/events${since}`);
  if (conn.closed || !r.ok) return;
  const list = Array.isArray(r.data?.events) ? r.data.events : [];
  for (const ev of list) {
    if (ev.id) {
      if (conn.seen.has(ev.id)) continue;
      conn.seen.add(ev.id);
      if (conn.seen.size > MAX_SEEN_EVENT_IDS) {
        conn.seen.delete(conn.seen.values().next().value);
      }
    }
    if (ev.created_at) conn.cursor = maxIso(conn.cursor, ev.created_at);
    dispatchEvent(conn, ev);
  }
  const dl = r.data?.driver_location;
  if (
    dl &&
    isFiniteCoord(dl.lat) &&
    isFiniteCoord(dl.lng) &&
    dl.updated_at &&
    dl.updated_at !== conn.lastLocationAt
  ) {
    conn.lastLocationAt = dl.updated_at;
    const payload = {
      lat: Number(dl.lat),
      lng: Number(dl.lng),
      bearing: Number.isFinite(Number(dl.bearing)) ? Number(dl.bearing) : null,
      updated_at: dl.updated_at,
      freshness: dl.freshness ?? null,
      gps_age_seconds: dl.gps_age_seconds ?? null,
    };
    for (const sub of [...conn.subscribers]) {
      sub.callbacksRef.current.onLocation?.(payload);
    }
  }
  if (r.data?.status && r.data.status !== conn.lastStatus) {
    conn.lastStatus = r.data.status;
    for (const sub of [...conn.subscribers]) {
      sub.callbacksRef.current.onOrderStatus?.({
        status: r.data.status,
        version: r.data?.version ?? null,
        updated_at: r.data?.updated_at ?? null,
      });
    }
  }
}

function startPolling(conn) {
  if (conn.closed || conn.polling) return;
  conn.polling = true;
  setConnState(conn, { transport: "polling", connected: false });
  pollOnce(conn);
  conn.pollTimer = setInterval(() => pollOnce(conn), conn.pollIntervalMs);
  conn.onVisible = () => { if (!document.hidden) pollOnce(conn); };
  document.addEventListener("visibilitychange", conn.onVisible);
}

function stopPolling(conn) {
  conn.polling = false;
  if (conn.pollTimer) {
    clearInterval(conn.pollTimer);
    conn.pollTimer = null;
  }
  if (conn.onVisible) {
    document.removeEventListener("visibilitychange", conn.onVisible);
    conn.onVisible = null;
  }
}

// Pelanggan baru bisa meminta interval lebih cepat (chat 5 dtk vs
// tracker 10 dtk): pakai yang tercepat; bila polling sudah jalan
// dengan interval lebih lambat, mulai ulang timernya.
function refreshPollInterval(conn) {
  const fastest = Math.min(
    ...[...conn.subscribers].map((sub) => sub.pollIntervalMs),
  );
  if (!Number.isFinite(fastest) || fastest === conn.pollIntervalMs) return;
  conn.pollIntervalMs = fastest;
  if (conn.polling) {
    stopPolling(conn);
    startPolling(conn);
  }
}

async function setupConnection(conn) {
  setConnState(conn, { transport: "connecting" });
  const cfg = await apiFetch("/realtime/config");
  if (conn.closed) return;
  setConnState(conn, { realtimeAvailable: Boolean(cfg.ok && cfg.data?.enabled) });
  const pusherCfg = cfg.ok ? cfg.data?.pusher : null;
  if (!pusherCfg?.key) {
    startPolling(conn);
    return;
  }
  let PusherLib;
  try {
    PusherLib = await loadPusherJs();
  } catch {
    if (!conn.closed) startPolling(conn);
    return;
  }
  if (conn.closed) return;
  try {
    conn.pusher = new PusherLib(pusherCfg.key, {
      cluster: pusherCfg.cluster || "ap1",
      forceTLS: true,
      authorizer: (ch) => ({
        authorize: (socketId, callback) => {
          authorizeChannel(socketId, ch.name, conn.refreshedRef)
            .then((data) => callback(false, data))
            .catch((err) => callback(true, err));
        },
      }),
    });
  } catch {
    if (!conn.closed) startPolling(conn);
    return;
  }
  conn.channel = conn.pusher.subscribe(`private-order-${conn.orderId}`);
  conn.channel.bind("pusher:subscription_succeeded", () => {
    if (conn.closed) return;
    stopPolling(conn);
    setConnState(conn, { transport: "websocket", connected: true });
    pollOnce(conn); // kejar event yang terlewat selama connect
  });
  conn.channel.bind("pusher:subscription_error", () => {
    if (!conn.closed) startPolling(conn);
  });
  conn.channel.bind("chat:message", (data) => {
    if (!conn.closed) dispatchEvent(conn, { event: "chat:message", ...(data || {}) });
  });
  conn.channel.bind("order:status", (data) => {
    if (!conn.closed) dispatchEvent(conn, { event: "order:status", ...(data || {}) });
  });
  conn.channel.bind("location:update", (data) => {
    if (!conn.closed) dispatchEvent(conn, { event: "location:update", ...(data || {}) });
  });
  conn.pusher.connection.bind("disconnected", () => {
    if (!conn.closed) {
      setConnState(conn, { connected: false });
      startPolling(conn);
    }
  });
  // Bila WS tidak tersambung dalam 8 detik, polling dulu — WS yang
  // berhasil connect belakangan tetap mengambil alih (subscription
  // succeeded menghentikan polling).
  conn.watchdog = setTimeout(() => {
    if (!conn.closed && !conn.connected) startPolling(conn);
  }, WS_CONNECT_TIMEOUT_MS);
}

function teardownConnection(conn) {
  conn.closed = true;
  stopPolling(conn);
  if (conn.watchdog) clearTimeout(conn.watchdog);
  try {
    if (conn.channel) conn.channel.unbind_all();
  } catch {
    /* abaikan */
  }
  try {
    if (conn.pusher) conn.pusher.disconnect();
  } catch {
    /* abaikan */
  }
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

  useEffect(() => {
    if (!orderId || !enabled) {
      setTransport("off");
      setConnected(false);
      return undefined;
    }
    let conn = sharedConnections.get(orderId);
    if (!conn) {
      conn = {
        orderId,
        subscribers: new Set(),
        transport: "off",
        connected: false,
        realtimeAvailable: false,
        seen: new Set(),
        cursor: null,
        lastLocationAt: null,
        lastStatus: null,
        pollIntervalMs,
        polling: false,
        pollTimer: null,
        watchdog: null,
        pusher: null,
        channel: null,
        refreshedRef: { current: false },
        closed: false,
      };
      sharedConnections.set(orderId, conn);
    }
    const sub = {
      callbacksRef,
      setTransport,
      setConnected,
      setRealtimeAvailable,
      pollIntervalMs,
    };
    conn.subscribers.add(sub);
    // Samakan state pelanggan baru dengan koneksi yang sudah jalan.
    setTransport(conn.transport);
    setConnected(conn.connected);
    setRealtimeAvailable(conn.realtimeAvailable);
    refreshPollInterval(conn);
    if (conn.subscribers.size === 1) setupConnection(conn);
    return () => {
      conn.subscribers.delete(sub);
      if (conn.subscribers.size === 0) {
        sharedConnections.delete(orderId);
        teardownConnection(conn);
      } else {
        refreshPollInterval(conn);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, enabled, pollIntervalMs]);

  return { transport, connected, realtimeAvailable };
}
