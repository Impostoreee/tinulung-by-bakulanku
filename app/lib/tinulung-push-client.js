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
// Mematikan: POST /drivers/me/push/unsubscribe { endpoint perangkat
// ini } + pushManager unsubscribe — HANYA langganan perangkat ini,
// langganan perangkat lain driver yang sama tidak disentuh.
//
// Status per perangkat (klaster A poin 5): getPushStatus mengirim
// endpoint langganan browser INI (?endpoint=...) dan server menjawab
// subscribed hanya bila endpoint itu terdaftar untuk akun ini —
// bukan bila perangkat mana pun terdaftar. Tanpa langganan di browser
// ini, status = belum aktif di perangkat ini walau HP lain aktif.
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

// Langganan push browser INI (null bila belum ada / tidak didukung).
async function currentSubscription() {
  if (!pushSupported()) return null;
  try {
    const registration =
      (await navigator.serviceWorker.getRegistration()) ||
      (await navigator.serviceWorker.getRegistration("/sw.js"));
    if (!registration) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function getPushStatus(base = "/drivers/me/push") {
  const subscription = await currentSubscription();
  const endpoint = subscription?.endpoint || null;
  const path = endpoint
    ? `${base}/status?endpoint=${encodeURIComponent(endpoint)}`
    : `${base}/status`;
  const r = await apiFetch(path);
  if (!r.ok) throw new Error(r.error || "Gagal memeriksa status notifikasi.");
  return { ...r.data, device_endpoint: endpoint };
}

export async function enablePush(base = "/drivers/me/push") {
  if (!pushSupported()) throw new Error("unsupported");
  if (Notification.permission === "denied") throw new Error("denied");
  const status = await getPushStatus(base);
  if (!status.configured || !status.public_key) throw new Error("not-configured");
  // Selalu daftarkan/segarkan langganan perangkat INI (upsert di
  // server) — status aktif di perangkat lain tidak menghalangi, dan
  // kunci langganan lama perangkat ini ikut diperbarui.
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
  const subscription = await currentSubscription();
  // Tidak ada langganan di browser ini = sudah nonaktif di perangkat
  // ini. JANGAN kirim endpoint kosong: itu dulu menghapus langganan
  // SEMUA perangkat driver ini.
  if (!subscription) return { already: true };
  const endpoint = subscription.endpoint;
  try {
    await apiFetch(`${base}/unsubscribe`, {
      method: "POST",
      body: { endpoint },
    });
  } finally {
    await subscription.unsubscribe().catch(() => {});
  }
  return { already: false };
}
