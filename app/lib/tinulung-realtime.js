// Realtime Tinulung (server) — penerbit event + otorisasi channel privat.
//
// KENAPA BUKAN SERVER WEBSOCKET SENDIRI:
//   Aplikasi Next.js jalan di Vercel (serverless): route handler hidup
//   sebentar per permintaan dan tidak ada proses panjang yang bisa
//   memegang koneksi WebSocket. Server WebSocket di `next dev` / `next
//   start` sendiri TIDAK akan jalan di Vercel — jangan diklaim jalan.
//   Karena itu dipakai Pusher Channels (layanan WebSocket terkelola):
//     * Browser membuka koneksi WebSocket sungguhan (wss) ke Pusher.
//     * Server Next.js HANYA (a) menandatangani langganan channel privat
//       (POST /api/tinulung/realtime/auth — sesi backend diverifikasi,
//       pemohon harus pihak order itu) dan (b) menerbitkan event lewat
//       Pusher REST API dari route handler (stateless, tanpa dependensi
//       baru: HMAC-SHA256 + fetch bawaan Node).
//     * Secret Pusher TIDAK PERNAH ke klien; klien hanya menerima key
//       publik + cluster lewat GET /api/tinulung/realtime/config.
//   Bila Pusher belum dikonfigurasi (env kosong), publishOrderEvent
//   tetap mencatat event ke outbox (tinulung_realtime_events, migrasi
//   003) dan klien memakai polling cerdas ke /events — tidak ada klaim
//   "live" palsu.
//
// Channel: `private-order-<orderId>` (satu channel per order; privat =
//   langganan wajib otorisasi). Event (pola Kawai bagian F & J):
//   `chat:message`, `order:status`, `location:update`,
//   `order:call_requested` (pelanggan minta driver menelepon, ITEM 1).
//   Payload TIDAK PERNAH berisi base_fare/per_km_rate, pendapatan
//   driver, atau pembagian hasil — hanya isi yang memang boleh dilihat
//   pihak order itu (pesan chat, status + version, posisi driver).
//
// Env:
//   TINULUNG_REALTIME_PROVIDER — `pusher` (atau kosong = polling saja)
//   PUSHER_APP_ID / PUSHER_KEY / PUSHER_SECRET / PUSHER_CLUSTER
//   (cluster default `ap1` = Singapura, terdekat dari Indonesia).
//   Tanpa ketiganya, realtimeEnabled() false dan semua publish hanya
//   masuk outbox.
import crypto from "crypto";
import { query } from "./tinulung-db.js";

export const REALTIME_EVENTS = ["chat:message", "order:status", "location:update", "order:call_requested"];
export const REALTIME_CHANNEL_PREFIX = "private-order-";

export function channelForOrder(orderId) {
  return `${REALTIME_CHANNEL_PREFIX}${orderId}`;
}

export function realtimeProvider() {
  const provider = (process.env.TINULUNG_REALTIME_PROVIDER || "").trim().toLowerCase();
  if (provider === "pusher") return "pusher";
  return "none";
}

// Realtime aktif hanya bila provider dipilih DAN kredensial Pusher lengkap.
export function realtimeEnabled() {
  return (
    realtimeProvider() === "pusher" &&
    Boolean(process.env.PUSHER_APP_ID) &&
    Boolean(process.env.PUSHER_KEY) &&
    Boolean(process.env.PUSHER_SECRET)
  );
}

// Konfigurasi yang BOLEH ke klien (key Pusher bersifat publik; secret
// tidak pernah keluar dari server).
export function realtimePublicConfig() {
  if (!realtimeEnabled()) {
    return { provider: "none", enabled: false, pusher: null };
  }
  return {
    provider: "pusher",
    enabled: true,
    pusher: {
      key: process.env.PUSHER_KEY,
      cluster: process.env.PUSHER_CLUSTER || "ap1",
    },
  };
}

// ---------- Pusher REST API (tanpa dependensi baru) ----------
// Auth REST Pusher: query auth_key/auth_timestamp/auth_version/body_md5
// + auth_signature = HMAC-SHA256(secret, "POST\n<path>\n<query>").
// Lihat https://pusher.com/docs/channels/server_api/authenticating-users/

function pusherRestConfig() {
  return {
    appId: process.env.PUSHER_APP_ID,
    key: process.env.PUSHER_KEY,
    secret: process.env.PUSHER_SECRET,
    cluster: process.env.PUSHER_CLUSTER || "ap1",
  };
}

async function publishToPusher(channel, event, data) {
  const { appId, key, secret, cluster } = pusherRestConfig();
  const body = JSON.stringify({ name: event, channel, data: JSON.stringify(data) });
  const bodyMd5 = crypto.createHash("md5").update(body).digest("hex");
  const timestamp = Math.floor(Date.now() / 1000);
  const path = `/apps/${appId}/events`;
  const authQuery =
    `auth_key=${encodeURIComponent(key)}` +
    `&auth_timestamp=${timestamp}` +
    `&auth_version=1.0` +
    `&body_md5=${bodyMd5}`;
  const stringToSign = `POST\n${path}\n${authQuery}`;
  const signature = crypto.createHmac("sha256", secret).update(stringToSign).digest("hex");
  const url = `https://api-${cluster}.pusher.com${path}?${authQuery}&auth_signature=${signature}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`Pusher publish gagal (HTTP ${res.status})`);
  }
}

// ---------- otorisasi channel privat ----------
// Channel `private-order-<uuid>`: hanya pihak order itu (pelanggan
// pemilik / driver yang ditugaskan / admin). Socket_id Pusher format
// "123.456". Mengembalikan { auth } untuk pusher-js, atau { error }.

export function authorizePusherChannel({ socketId, channelName }) {
  if (!realtimeEnabled()) {
    return { error: "Realtime belum dikonfigurasi.", code: "REALTIME_NOT_CONFIGURED" };
  }
  if (!socketId || !/^\d+\.\d+$/.test(String(socketId))) {
    return { error: "socket_id tidak valid.", code: "INVALID_SOCKET_ID" };
  }
  const match = new RegExp(`^${REALTIME_CHANNEL_PREFIX}([0-9a-f-]{36})$`).exec(
    String(channelName || ""),
  );
  if (!match) {
    return { error: "channel_name tidak valid.", code: "INVALID_CHANNEL" };
  }
  const { key, secret } = pusherRestConfig();
  const stringToSign = `${socketId}:${channelName}`;
  const signature = crypto.createHmac("sha256", secret).update(stringToSign).digest("hex");
  return { auth: `${key}:${signature}`, channel: channelName, orderId: match[1] };
}

// ---------- terbitkan satu event order ----------
// TIDAK PERNAH melempar: outbox dan/atau Pusher gagal = event tetap
// tersimpan di sumber kebenaran (tabel chat / orders / drivers) dan
// klien tetap mendapatkannya lewat polling /events. Route pemanggil
// WAJIB await ini (serverless membekukan proses setelah respons).
export async function publishOrderEvent({ orderId, event, payload = {} }) {
  if (!orderId || !REALTIME_EVENTS.includes(event)) {
    return { published: false, reason: "invalid-event" };
  }
  const body = { order_id: orderId, event, ...payload, at: new Date().toISOString() };
  // 1. Outbox — sumber polling cerdas; gagal (mis. migrasi 003 belum
  //    dijalankan) tidak boleh menggagalkan publish / permintaan utama.
  try {
    await query(
      `INSERT INTO tinulung_realtime_events (order_id, event, payload)
       VALUES ($1, $2, $3)`,
      [orderId, event, JSON.stringify(body)],
    );
  } catch {
    /* outbox belum tersedia — lanjut ke Pusher / diam */
  }
  // 2. Pusher — hanya bila dikonfigurasi.
  if (!realtimeEnabled()) {
    return { published: false, reason: "realtime-not-configured" };
  }
  try {
    await publishToPusher(channelForOrder(orderId), event, body);
    return { published: true };
  } catch (err) {
    console.error("[tinulung-realtime] publish gagal", err.message);
    return { published: false, reason: "publish-failed" };
  }
}
