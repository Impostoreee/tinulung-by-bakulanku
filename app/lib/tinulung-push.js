// Notifikasi push (Web Push) untuk tawaran order baru ke driver.
//
// KENAPA WEB PUSH, BUKAN PUSHER:
//   Pusher (dan polling 5 detik) hanya hidup selama aplikasi terbuka —
//   koneksi WebSocket mati begitu browser ditutup / HP tidur. Web Push
//   dikirim lewat push service browser (FCM dsb.) dan ditampilkan
//   service worker walau aplikasi tertutup. Ini TAMBAHAN di atas
//   polling/Pusher yang sudah ada — keduanya TIDAK diubah.
//
// ALUR:
//   1. Driver mengaktifkan di Pengaturan (dashboard driver):
//      Notification.requestPermission() -> service worker (/sw.js)
//      -> pushManager.subscribe({ applicationServerKey: kunci VAPID
//      publik }) -> POST /drivers/me/push/subscribe (migrasi 029).
//   2. Saat tawaran order baru dibuat (POST /dispatch dan REJECT/
//      TIMEOUT -> kandidat berikut), route memanggil notifyNewOffer()
//      best-effort (tidak pernah melempar / menggagalkan dispatch).
//   3. Service worker menerima event `push`, menampilkan notifikasi;
//      ketukan membuka /driver/dashboard.
//
// KRIPTO (tanpa dependensi baru — node:crypto saja):
//   - VAPID (RFC 8292): JWT ES256, aud = origin endpoint push service,
//     exp 12 jam, sub = VAPID_SUBJECT.
//   - Enkripsi isi (RFC 8291, aes128gcm): ECDH P-256 + HKDF-SHA256 +
//     AES-128-GCM. Payload terenkripsi end-to-end antara server dan
//     browser driver; push service hanya melihat ciphertext.
//
// ENV (Vercel — Production; WAJIB diisi Andrea agar push benar-benar
// terkirim; tanpa ini pushEnabled() false dan semua pengiriman diam):
//   VAPID_PUBLIC_KEY  — kunci publik base64url (65 byte, diawali "04")
//   VAPID_PRIVATE_KEY — kunci privat base64url (32 byte)
//   VAPID_SUBJECT     — kontak pemilik, mis. "mailto:cs@bakulanku.web.id"
//                       (default "https://tinulung.web.id").
// KUNCI DIBUAT SEKALI (11 Des 2026) — jangan buat ulang: langganan
// browser yang sudah tersimpan terikat pada kunci ini.
import crypto from "crypto";
import { query } from "./tinulung-db.js";
import { rupiah } from "./fares.js";

const PUSH_TTL_SECONDS = 60; // Tawaran hidup 30 detik — push basi tidak perlu antre.
const RECORD_SIZE = 4096;

function b64urlEncode(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function b64urlDecode(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(s, "base64");
}

function vapidConfig() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "").trim() || "https://tinulung.web.id";
  return { publicKey, privateKey, subject };
}

// Push aktif hanya bila sepasang kunci VAPID terisi. Tanpa kunci,
// subscribe ditolak halus (bukan 500) dan pengiriman dilewati diam.
export function pushEnabled() {
  const { publicKey, privateKey } = vapidConfig();
  return Boolean(publicKey && privateKey);
}

export function vapidPublicKey() {
  return vapidConfig().publicKey || null;
}

// ---------- VAPID JWT (RFC 8292, ES256) ----------
function vapidJwt(endpoint) {
  const { publicKey, privateKey, subject } = vapidConfig();
  const pubBytes = b64urlDecode(publicKey);
  const privBytes = b64urlDecode(privateKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04 || privBytes.length !== 32) {
    throw new Error("Kunci VAPID tidak valid (publik harus 65 byte, privat 32 byte).");
  }
  const x = b64urlEncode(pubBytes.subarray(1, 33));
  const y = b64urlEncode(pubBytes.subarray(33, 65));
  const d = b64urlEncode(privBytes);
  const key = crypto.createPrivateKey({
    key: { kty: "EC", crv: "P-256", x, y, d },
    format: "jwk",
  });
  const header = b64urlEncode(
    Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payload = b64urlEncode(
    Buffer.from(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
        sub: subject,
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign(null, Buffer.from(signingInput), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${b64urlEncode(signature)}`;
}

// ---------- Enkripsi isi (RFC 8291, aes128gcm) ----------
// Mengembalikan Buffer siap kirim sebagai body POST ke endpoint.
export function encryptPushPayload(subscription, payload) {
  const clientPublic = b64urlDecode(subscription.keys.p256dh);
  const authSecret = b64urlDecode(subscription.keys.auth);
  if (clientPublic.length !== 65 || clientPublic[0] !== 0x04) {
    throw new Error("Kunci p256dh langganan tidak valid.");
  }
  if (authSecret.length < 16) {
    throw new Error("Kunci auth langganan tidak valid.");
  }
  const serverEcdh = crypto.createECDH("prime256v1");
  serverEcdh.generateKeys();
  const serverPublic = serverEcdh.getPublicKey();
  const sharedSecret = serverEcdh.computeSecret(clientPublic);

  // IKM = HKDF(auth, shared, "WebPush: info" || 0x00 || clientPub || serverPub)
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info"),
    Buffer.from([0x00]),
    clientPublic,
    serverPublic,
  ]);
  const ikm = crypto.hkdfSync("sha256", authSecret, sharedSecret, keyInfo, 32);

  const salt = crypto.randomBytes(16);
  const prk = crypto.hkdfSync("sha256", salt, ikm, Buffer.alloc(0), 32);
  const cek = crypto.hkdfSync(
    "sha256",
    prk,
    Buffer.alloc(0),
    Buffer.concat([Buffer.from("Content-Encoding: aes128gcm"), Buffer.from([0x00, 0x01])]),
    16,
  );
  const nonce = crypto.hkdfSync(
    "sha256",
    prk,
    Buffer.alloc(0),
    Buffer.concat([Buffer.from("Content-Encoding: nonce"), Buffer.from([0x00, 0x01])]),
    12,
  );

  const plaintext = Buffer.concat([Buffer.from(JSON.stringify(payload), "utf8"), Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(RECORD_SIZE, 0);
  return Buffer.concat([salt, recordSize, serverPublic, ciphertext]);
}

// ---------- Kirim satu push ke satu langganan ----------
// Mengembalikan { ok } / { ok: false, gone } (gone = endpoint mati,
// 404/410 — pemanggil menghapus barisnya). Tidak pernah melempar.
async function sendToSubscription(subscription, payload) {
  try {
    const jwt = vapidJwt(subscription.endpoint);
    const body = encryptPushPayload(subscription, payload);
    const res = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        Authorization: `vapid t=${jwt}, k=${vapidConfig().publicKey}`,
        TTL: String(PUSH_TTL_SECONDS),
      },
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404 || res.status === 410) return { ok: false, gone: true };
    if (!res.ok) return { ok: false, gone: false, status: res.status };
    return { ok: true };
  } catch (err) {
    console.error("[tinulung-push] kirim gagal", err.message);
    return { ok: false, gone: false };
  }
}

// ---------- Kirim push ke semua perangkat seorang driver ----------
// Best-effort: gagal (mis. kunci belum diisi / tabel belum ada) = diam,
// TIDAK PERNAH melempar — pemanggil (dispatch) tidak boleh gagal
// hanya karena push.
export async function sendPushToDriver(driverId, payload) {
  if (!driverId || !pushEnabled()) return { sent: 0, skipped: true };
  let subs;
  try {
    const { rows } = await query(
      `SELECT id, endpoint, p256dh, auth FROM tinulung_push_subscriptions
        WHERE driver_id = $1`,
      [driverId],
    );
    subs = rows;
  } catch {
    return { sent: 0, skipped: true }; // tabel (migrasi 029) belum ada
  }
  if (!subs.length) return { sent: 0, skipped: true };
  let sent = 0;
  for (const sub of subs) {
    const result = await sendToSubscription(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      payload,
    );
    if (result.ok) {
      sent += 1;
      query(
        "UPDATE tinulung_push_subscriptions SET last_used_at = now() WHERE id = $1",
        [sub.id],
      ).catch(() => {});
    } else if (result.gone) {
      // Endpoint kedaluwarsa (browser dihapus / langganan dicabut):
      // hapus supaya pengiriman berikutnya tidak mengulanginya.
      query("DELETE FROM tinulung_push_subscriptions WHERE id = $1", [sub.id]).catch(
        () => {},
      );
    }
  }
  return { sent, skipped: false };
}

// ---------- Hook: tawaran order baru ----------
// Dipanggil route dispatch SETELAH tawaran OFFERED tersimpan (di luar
// transaksi — pengiriman push tidak boleh menahan / menggagalkan
// pembuatan tawaran). `order` = baris tinulung_orders (butuh
// service_type, variant, pickup_address, total_fare).
export async function notifyNewOffer({ driverId, order, attempt }) {
  try {
    return await notifyNewOfferInner({ driverId, order, attempt });
  } catch {
    return { sent: 0, skipped: true };
  }
}

async function notifyNewOfferInner({ driverId, order, attempt }) {
  if (!driverId || !order) return { sent: 0, skipped: true };
  const service = [order.service_type, order.variant].filter(Boolean).join(" ") || "Tinulung";
  const pickup = order.pickup_address ? String(order.pickup_address).slice(0, 80) : null;
  const fare =
    order.total_fare != null ? rupiah(Number(order.total_fare)) : null;
  const body = [
    pickup ? `Jemput: ${pickup}` : null,
    fare ? `Tarif ${fare}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return sendPushToDriver(driverId, {
    title: `Tawaran order baru — ${service}`,
    body: body || "Ada tawaran order baru untukmu. Buka dashboard driver.",
    url: "/driver/dashboard",
    order_id: order.id ?? null,
    attempt_id: attempt?.id ?? null,
    type: "new-offer",
  });
}

export { b64urlEncode, b64urlDecode };
