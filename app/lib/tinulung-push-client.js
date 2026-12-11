// Klien push (Web Push) — awalnya untuk dashboard driver (komponen
// DriverPushSettings), digeneralisasi Batch C T Merchant: semua fungsi
// menerima parameter base path endpoint push, default
// "/drivers/me/push" (perilaku driver tidak berubah); merchant memakai
// "/merchants/me/push". Semua langkah aman bila tidak didukung:
// browser lama / tanpa service worker / tanpa PushManager mengembalikan
// status "unsupported" dan tombol tidak ditampilkan sebagai aktif.
//
// Urutan mengaktifkan:
//   1. GET /drivers/me/push/status -> { configured, public_key, subscribed }
//      (configured=false berarti kunci VAPID belum diisi di env Vercel —
//      tombol tetap ada tapi menjelaskan push belum bisa diaktifkan.)
//   2. Notification.requestPermission() — HARUS dari ketukan pengguna.
//   3. navigator.serviceWorker.register("/sw.js").
//   4. pushManager.subscribe({ userVisibleOnly: true,
//      applicationServerKey: kunci VAPID publik (base64url -> Uint8Array) }).
//   5. POST /drivers/me/push/subscribe { endpoint, keys: { p256dh, auth } }.
// Mematikan: pushManager.getSubscription() -> unsubscribe() +
// POST /drivers/me/push/unsubscribe { endpoint }.
import { apiFetch } from "./tinulung-api.js";

export function pushSupported() {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function pushPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission; // "granted" | "denied" | "default"
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

function arrayBufferToBase64url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function getPushStatus(base = "/drivers/me/push") {
  const r = await apiFetch(`${base}/status`);
  if (!r.ok) throw new Error(r.error || "Gagal memeriksa status notifikasi.");
  return r.data;
}

export async function enablePush(base = "/drivers/me/push") {
  if (!pushSupported()) throw new Error("unsupported");
  if (Notification.permission === "denied") throw new Error("denied");
  const status = await getPushStatus(base);
  if (!status.configured || !status.public_key) throw new Error("not-configured");
  if (status.subscribed) return { already: true };
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("denied");
  const registration = await navigator.serviceWorker.register("/sw.js");
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(status.public_key),
    });
  }
  const subJson = subscription.toJSON();
  const r = await apiFetch(`${base}/subscribe`, {
    method: "POST",
    body: {
      endpoint: subJson.endpoint,
      keys: { p256dh: subJson.keys.p256dh, auth: subJson.keys.auth },
      user_agent: navigator.userAgent || null,
    },
  });
  if (!r.ok) {
    // Langganan browser sudah dibuat tapi server menolak menyimpan —
    // cabut lagi supaya tidak ada langganan yatim.
    await subscription.unsubscribe().catch(() => {});
    throw new Error(r.error || "Gagal menyimpan langganan notifikasi.");
  }
  return { already: false };
}

export async function disablePush(base = "/drivers/me/push") {
  if (!pushSupported()) return { already: true };
  const registration = await navigator.serviceWorker.getRegistration("/sw.js");
  const subscription = registration
    ? await registration.pushManager.getSubscription()
    : null;
  if (subscription) {
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe().catch(() => {});
    await apiFetch(`${base}/unsubscribe`, {
      method: "POST",
      body: { endpoint },
    }).catch(() => {});
  } else {
    await apiFetch(`${base}/unsubscribe`, {
      method: "POST",
      body: { endpoint: null },
    }).catch(() => {});
  }
  return { already: false };
}
