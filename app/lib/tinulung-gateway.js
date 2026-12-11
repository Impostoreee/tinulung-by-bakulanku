// Klien gateway top-up Tinulung — Duitku (Pop) dan DANA (Hosted Checkout).
// Pola signature/callback mengikuti backend toko Bakulanku
// (~/workspace/bakulan-standalone/backend/src/lib/duitku.js dan
// lib/dana.js) — HANYA pola, bukan kredensial: kredensial gateway dibaca
// dari env di sini, TIDAK PERNAH hardcode, TIDAK PERNAH ditulis ke log
// atau respons.
//
// STATUS GATEWAY (10 Des 2026 — JANGAN klaim sebaliknya):
//   * Duitku Production merchant D26145 masih Inactive (belum disetujui
//     Duitku). Mode default 'sandbox'.
//   * DANA masih 'Production Testing' (5 trx/hari, Rp50.000/hari),
//     tombol Go Live belum ada. Mode default 'sandbox'.
// Sampai keduanya aktif, top-up produksi TIDAK BISA jalan; kode ini siap
// dipakai begitu kredensial + aktivasi beres (lihat
// ~/workspace/your_files/tinulung-admin-pin-instruksi.md — bagian gateway,
// dan docs/uji-end-to-end.md).
//
// Aturan keras:
//   * Saldo HANYA bertambah lewat creditGatewayTopup() — dipanggil dari
//     callback/notifikasi yang signature-nya SUDAH terverifikasi.
//   * Yang dikredit SELALU amount yang TERCATAT di database, bukan angka
//     yang dikirim gateway.
//   * Idempotency: baris top-up dikunci (FOR UPDATE) dan hanya dikredit
//     bila masih PENDING; entri ledger memakai idempotency_key
//     'topup:<merchant_order_id>' sehingga callback ganda tidak menambah
//     saldo dua kali.
//   * Kode toleran bila migrasi 005 belum dijalankan: query ke
//     tinulung_gateway_topups melempar 42P01 — route menangkapnya lewat
//     isMissingTableError() dan menjawab 503 yang jelas (bukan crash).
import crypto from "node:crypto";
import { insertLedger } from "./tinulung-helpers.js";

// ---------------------------------------------------------------------------
// Konfigurasi (env saja — tanpa env, gateway dianggap belum terkonfigurasi)
// ---------------------------------------------------------------------------

export function getDuitkuConfig() {
  const merchantCode = (process.env.DUITKU_MERCHANT_CODE || "").trim();
  const apiKey = process.env.DUITKU_API_KEY || "";
  if (!merchantCode || !apiKey) return null;
  return {
    merchantCode,
    apiKey,
    mode: (process.env.DUITKU_MODE || "sandbox").trim().toLowerCase() === "production"
      ? "production"
      : "sandbox",
  };
}

export function getDanaConfig() {
  const merchantId = (process.env.DANA_MERCHANT_ID || "").trim();
  const clientId = (process.env.DANA_CLIENT_ID || "").trim();
  const privateKey = process.env.DANA_PRIVATE_KEY || "";
  const danaPublicKey = process.env.DANA_PUBLIC_KEY || "";
  if (!merchantId || !clientId || !privateKey) return null;
  return {
    merchantId,
    clientId,
    privateKey: normalizePem(privateKey),
    danaPublicKey: danaPublicKey ? normalizePem(danaPublicKey) : "",
    mode: (process.env.DANA_MODE || "sandbox").trim().toLowerCase() === "production"
      ? "production"
      : "sandbox",
    externalStoreId: (process.env.DANA_EXTERNAL_STORE_ID || "").trim(),
  };
}

// Ringkasan status gateway TANPA nilai rahasia — aman dipakai di respons
// admin / halaman status. `enabled` di sini hanya berarti "kredensial
// lengkap", BUKAN "merchant sudah aktif di sisi gateway".
export function gatewayStatus() {
  const duitku = getDuitkuConfig();
  const dana = getDanaConfig();
  return {
    duitku: {
      configured: Boolean(duitku),
      mode: duitku?.mode ?? null,
      // D26145 masih Inactive (10 Des 2026) — produksi belum bisa dipakai
      // sampai Duitku menyetujui aktivasi, apa pun isi env di sini.
      production_ready: false,
    },
    dana: {
      configured: Boolean(dana),
      mode: dana?.mode ?? null,
      // Masih Production Testing (10 Des 2026) — Go Live belum ada.
      production_ready: false,
    },
  };
}

// Path notifikasi DANA yang ikut ditandatangani. HARUS sama persis dengan
// path callbackUrl yang didaftarkan di dashboard DANA. Default = path
// route Next.js kita; ubah env hanya bila callbackUrl didaftarkan beda.
export function danaNotifyPath() {
  return (process.env.DANA_NOTIFY_PATH || "/api/tinulung/wallet/dana-notify").trim();
}

export function newMerchantOrderId() {
  return `TP-${crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
}

// ID invoice tip (awalan TIP- supaya callback Duitku bisa membedakan tip
// dari top-up TP-; lihat duitku-callback).
export function newTipMerchantOrderId() {
  return `TIP-${crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
}

// Error Postgres "relation does not exist" — migrasi 005 belum dijalankan.
export function isMissingTableError(err) {
  return Boolean(err && (err.code === "42P01" || /relation .* does not exist/i.test(err.message || "")));
}

// ---------------------------------------------------------------------------
// Duitku Pop — pola backend Bakulanku (lib/duitku.js)
//   createInvoice:  POST {api-sandbox|api-prod}.duitku.com/api/merchant/
//                   createInvoice, header x-duitku-signature =
//                   SHA256(merchantCode + timestamp + apiKey).
//   Callback:       form-urlencoded, signature =
//                   MD5(merchantCode + amount + merchantOrderId + apiKey),
//                   resultCode '00' = sukses dibayar.
//   Cek status:     POST .../api/merchant/transactionStatus, signature
//                   MD5(merchantCode + merchantOrderId + apiKey).
// ---------------------------------------------------------------------------

function duitkuBase(mode) {
  return mode === "production"
    ? "https://api-prod.duitku.com"
    : "https://api-sandbox.duitku.com";
}

export async function duitkuCreateInvoice({ amount, merchantOrderId, productDetails, email, callbackUrl, returnUrl, paymentMethod }) {
  const cfg = getDuitkuConfig();
  if (!cfg) return { configured: false };
  const timestamp = Date.now().toString();
  const signature = crypto
    .createHash("sha256")
    .update(cfg.merchantCode + timestamp + cfg.apiKey)
    .digest("hex");
  const res = await fetch(`${duitkuBase(cfg.mode)}/api/merchant/createInvoice`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-duitku-signature": signature,
      "x-duitku-timestamp": timestamp,
      "x-duitku-merchantcode": cfg.merchantCode,
    },
    body: JSON.stringify({
      merchantCode: cfg.merchantCode,
      paymentAmount: amount,
      merchantOrderId,
      productDetails,
      email,
      callbackUrl,
      returnUrl,
      ...(paymentMethod ? { paymentMethod } : {}),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.statusCode !== "00") {
    throw new Error(data.statusMessage || data.message || `Duitku gagal (${res.status})`);
  }
  return { configured: true, paymentUrl: data.paymentUrl, reference: data.reference };
}

export function verifyDuitkuCallback({ merchantCode, amount, merchantOrderId, signature }) {
  const cfg = getDuitkuConfig();
  if (!cfg || !merchantCode || !amount || !merchantOrderId || !signature) return false;
  const expected = crypto
    .createHash("md5")
    .update(cfg.merchantCode + String(amount) + merchantOrderId + cfg.apiKey)
    .digest("hex");
  // timingSafeEqual butuh panjang sama; bandingkan aman bila beda panjang.
  const a = Buffer.from(String(signature));
  const b = Buffer.from(expected);
  return cfg.merchantCode === merchantCode && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function duitkuCheckStatus(merchantOrderId) {
  const cfg = getDuitkuConfig();
  if (!cfg) return { configured: false };
  const signature = crypto
    .createHash("md5")
    .update(cfg.merchantCode + merchantOrderId + cfg.apiKey)
    .digest("hex");
  const res = await fetch(`${duitkuBase(cfg.mode)}/api/merchant/transactionStatus`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ merchantCode: cfg.merchantCode, merchantOrderId, signature }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.statusMessage || `Duitku gagal (${res.status})`);
  return { configured: true, ...data };
}

// ---------------------------------------------------------------------------
// DANA Hosted Checkout (SNAP asimetris) — pola backend Bakulanku (lib/dana.js)
//   stringToSign = METHOD:PATH:sha256hex(body-minified):X-TIMESTAMP
//   signature    = SHA256withRSA(private key merchant) -> Base64
//   X-TIMESTAMP  = waktu Jakarta (GMT+7), format YYYY-MM-DDTHH:mm:ss+07:00
//   Create order: POST /payment-gateway/v1.0/debit/payment-host-to-host.htm
//   Notifikasi:   DANA -> callbackUrl, body { originalPartnerReferenceNo
//                 (= merchantOrderId kita), latestTransactionStatus
//                 ('00' lunas, '05' batal/kedaluwarsa), amount: {value} }
//   Balasan notifikasi yang sah: HTTP 200 { responseCode: '2005600' }.
// ---------------------------------------------------------------------------

const DANA_HOSTED_PATH = "/payment-gateway/v1.0/debit/payment-host-to-host.htm";
const DANA_STATUS_PATH = "/payment-gateway/v1.0/debit/status.htm";
const DANA_CHANNEL_ID = "95221";

function danaBase(mode) {
  return mode === "production" ? "https://api.saas.dana.id" : "https://api.sandbox.dana.id";
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function jakartaTimestamp(at = new Date()) {
  const t = new Date(at.getTime() + 7 * 3600 * 1000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
    + `T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}+07:00`;
}

// Kunci PEM dari env sering tersimpan dengan \n harfiah — pulihkan dulu.
function normalizePem(value) {
  const text = String(value || "").replace(/\\n/g, "\n").trim();
  return text;
}

function minifyBody(body) {
  const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return text;
  }
}

function bodyHashMinified(rawBody) {
  return crypto.createHash("sha256").update(minifyBody(rawBody), "utf8").digest("hex").toLowerCase();
}

function bodyHashRaw(rawBody) {
  const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").toLowerCase();
}

function danaSign(privateKey, method, path, body, timestamp) {
  const bodyHash = crypto.createHash("sha256").update(minifyBody(body), "utf8").digest("hex").toLowerCase();
  const stringToSign = `${method}:${path}:${bodyHash}:${timestamp}`;
  return crypto.sign("sha256", Buffer.from(stringToSign, "utf8"), privateKey).toString("base64");
}

function danaVerifySignature(publicKey, signature, method, path, rawBody, timestamp) {
  let sig;
  try {
    sig = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  // Coba hash minified (spesifikasi SNAP), lalu hash mentah (DANA kadang
  // menandatangani body apa adanya). Keduanya sah karena signature tetap
  // harus cocok dengan DANA Public Key.
  for (const hash of [bodyHashMinified(rawBody), bodyHashRaw(rawBody)]) {
    const stringToSign = `${method}:${path}:${hash}:${timestamp}`;
    try {
      if (crypto.verify("sha256", Buffer.from(stringToSign, "utf8"), publicKey, sig)) return true;
    } catch {
      // Lanjut ke varian hash berikutnya.
    }
  }
  return false;
}

async function callDana(cfg, path, payload) {
  const body = JSON.stringify(payload);
  const timestamp = jakartaTimestamp();
  const headers = {
    "Content-Type": "application/json",
    "X-TIMESTAMP": timestamp,
    "X-SIGNATURE": danaSign(cfg.privateKey, "POST", path, body, timestamp),
    "X-PARTNER-ID": cfg.clientId,
    "X-EXTERNAL-ID": crypto.randomUUID().replace(/-/g, ""),
    "CHANNEL-ID": DANA_CHANNEL_ID,
  };
  const res = await fetch(`${danaBase(cfg.mode)}${path}`, { method: "POST", headers, body });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// Verifikasi notifikasi DANA. rawBody = body mentah (string) apa adanya —
// JANGAN parse dulu lalu stringify ulang; hash harus atas byte aslinya.
// headers: header request (huruf kecil). path: path endpoint penerima
// (default = danaNotifyPath()).
export function verifyDanaNotify(rawBody, headers, path = danaNotifyPath()) {
  const cfg = getDanaConfig();
  if (!cfg || !cfg.danaPublicKey) return false;
  const signature = headers["x-signature"] || "";
  const timestamp = headers["x-timestamp"] || "";
  if (!signature || !timestamp) return false;
  return danaVerifySignature(cfg.danaPublicKey, signature, "POST", path, rawBody, timestamp);
}

export async function danaCreateInvoice({ amount, merchantOrderId, productDetails, callbackUrl, returnUrl }) {
  const cfg = getDanaConfig();
  if (!cfg) return { configured: false };
  const payload = {
    partnerReferenceNo: String(merchantOrderId).slice(0, 64),
    merchantId: cfg.merchantId,
    amount: { value: Number(amount).toFixed(2), currency: "IDR" },
    ...(cfg.externalStoreId ? { externalStoreId: cfg.externalStoreId } : {}),
    // Sandbox DANA menolak validUpTo lebih dari 30 menit dari request.
    validUpTo: jakartaTimestamp(new Date(Date.now() + 25 * 60 * 1000)),
    urlParams: [
      { url: callbackUrl, type: "NOTIFICATION", isDeeplink: "N" },
      { url: returnUrl, type: "PAY_RETURN", isDeeplink: "N" },
    ],
    additionalInfo: {
      order: { orderTitle: String(productDetails || "Top up Saldo Tinulung").slice(0, 64), scenario: "REDIRECT" },
      mcc: "5814",
      envInfo: { sourcePlatform: "IPG", terminalType: "SYSTEM" },
    },
  };
  const { data } = await callDana(cfg, DANA_HOSTED_PATH, payload);
  if (data.responseCode !== "2005400" || !data.webRedirectUrl) {
    throw new Error(data.responseMessage ? `DANA: ${data.responseMessage} (${data.responseCode || ""})` : "DANA gagal membuat halaman pembayaran");
  }
  return { configured: true, paymentUrl: data.webRedirectUrl, reference: data.referenceNo || null };
}

// Tanya status pembayaran ke DANA (dipakai untuk konfirmasi manual /
// rekonsiliasi; BUKAN pengganti verifikasi signature notifikasi).
export async function danaQueryPayment(merchantOrderId) {
  const cfg = getDanaConfig();
  if (!cfg) return { configured: false };
  const payload = {
    originalPartnerReferenceNo: String(merchantOrderId),
    serviceCode: "54",
    merchantId: cfg.merchantId,
  };
  const { data } = await callDana(cfg, DANA_STATUS_PATH, payload);
  const status = data.latestTransactionStatus || data.transactionStatus || null;
  return { configured: true, paid: status === "00", transactionStatus: status, raw: data };
}

// ---------------------------------------------------------------------------
// Kredit saldo untuk top-up yang SUDAH terbayar — SATU-SATUNYA tempat saldo
// top-up bertambah selain jalur ini tidak ada. Dipakai bersama oleh
// callback Duitku, notifikasi DANA, dan (nanti) konfirmasi manual admin.
//
// Idempoten: baris top-up dikunci (FOR UPDATE) di dalam transaksi; hanya
// dikredit bila status masih PENDING. Notifikasi ganda / callback ganda
// tidak menambah saldo dua kali. Yang dikredit SELALU row.amount — nominal
// top-up yang tercatat di database, BUKAN angka yang dikirim gateway.
// `client` = klien transaksi pg (dari withTransaction).
// Mengembalikan: null (kode tidak ditemukan) | { already, amount, ... }.
// ---------------------------------------------------------------------------

export async function creditGatewayTopup(client, merchantOrderId, { payload = null } = {}) {
  const { rows } = await client.query(
    "SELECT * FROM tinulung_gateway_topups WHERE merchant_order_id = $1 FOR UPDATE",
    [merchantOrderId],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.status === "PAID") {
    return { already: true, amount: row.amount, customer_id: row.customer_id, gateway: row.gateway };
  }
  if (row.status !== "PENDING") {
    return { already: false, skipped: true, status: row.status, amount: row.amount, customer_id: row.customer_id, gateway: row.gateway };
  }
  const amount = Number(row.amount);
  const entry = await insertLedger(client, {
    account: `CUSTOMER_WALLET:${row.customer_id}`,
    entry_type: "TOPUP",
    ref_type: "TOPUP",
    ref_id: row.id,
    debit: 0,
    credit: amount,
    idempotency_key: `topup:${merchantOrderId}`,
    description: `Top-up Saldo Tinulung via ${row.gateway} Rp${amount.toLocaleString("id-ID")} (${merchantOrderId})`,
  });
  // insertLedger mengembalikan null bila idempotency_key sudah pernah
  // tercatat (replay di level ledger) — tetap tandai PAID supaya baris
  // tidak dikredit ulang lewat jalur lain.
  await client.query(
    `UPDATE tinulung_gateway_topups
        SET status = 'PAID', paid_at = now(),
            gateway_payload = COALESCE($2, gateway_payload)
      WHERE id = $1`,
    [row.id, payload ? JSON.stringify(payload) : null],
  );
  return { already: false, ledger_duplicate: entry === null, amount, customer_id: row.customer_id, gateway: row.gateway };
}

// Tandai top-up batal/kedaluwarsa menurut gateway (tanpa mengubah saldo).
export async function markGatewayTopupFailed(client, merchantOrderId, status, payload = null) {
  const { rows } = await client.query(
    `UPDATE tinulung_gateway_topups
        SET status = $2, gateway_payload = COALESCE($3, gateway_payload)
      WHERE merchant_order_id = $1 AND status = 'PENDING'
      RETURNING *`,
    [merchantOrderId, status, payload ? JSON.stringify(payload) : null],
  );
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// Tip driver via QRIS (Duitku) — pola sama seperti top-up di atas, tapi
// yang dikredit adalah DRIVER_PAYABLE (100% tip, tanpa komisi), dan rating
// penilai ditandai tip_paid=true. Idempotency ledger `tip:<order_id>`
// (satu rating per order -> driver dikredit tepat satu kali, jalan
// bayar mana pun yang lunas duluan; invoice lain yang terlanjur dibayar
// dikembalikan ke Saldo pelanggan — lihat creditGatewayTip).
// ---------------------------------------------------------------------------

// Kreditkan tip QRIS yang sudah lunas (callback terverifikasi).
//
// Keputusan berdasarkan KEADAAN RATING, bukan status baris invoice
// (ITEM 16, 11 Des 2026): pelanggan yang invoice-nya belum lunas bisa
// "Bayar lagi" (invoice baru), beralih ke Saldo, atau membatalkan tip
// lewat POST /api/tinulung/gateway-tips/resolve — invoice lama ditandai
// FAILED (superseded) di sana. Bila invoice lama itu ternyata TETAP
// dibayar dan callback-nya datang belakangan:
//   * tip masih menunggu pembayaran (tip QRIS, tip_paid=false) ->
//     kredit 100% ke driver + tip_paid=true, apa pun status baris
//     invoice (PENDING/FAILED/EXPIRED — uangnya benar-benar masuk dan
//     tipnya masih terutang).
//   * tip sudah lunas lewat jalan lain (Saldo / invoice lain) atau
//     sudah dibatalkan -> driver TIDAK dikredit lagi; jumlah yang
//     masuk kembali ke Saldo pelanggan (ledger REFUND, idempotency
//     `tip-refund:<merchant_order_id>`), baris invoice ditandai PAID
//     dengan payload refunded_to_balance.
// Callback ganda untuk invoice yang sama: baris sudah PAID -> already,
// tanpa memindahkan uang lagi. Urutan kunci baris tip -> rating sama
// dengan endpoint resolve (tip-sebelum-rating) supaya tidak deadlock;
// kunci rating menyerialkan dua invoice yang dibayar bersamaan — yang
// pertama mengkredit driver, yang kedua mengembalikan ke Saldo.
export async function creditGatewayTip(client, merchantOrderId, { payload = null } = {}) {
  const { rows } = await client.query(
    "SELECT * FROM tinulung_gateway_tips WHERE merchant_order_id = $1 FOR UPDATE",
    [merchantOrderId],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.status === "PAID") {
    return { already: true, amount: row.amount, order_id: row.order_id, driver_id: row.driver_id, gateway: row.gateway };
  }
  const amount = Number(row.amount);
  const { rows: ratingRows } = await client.query(
    `SELECT * FROM tinulung_ratings
      WHERE order_id = $1 AND reviewer_role = 'CUSTOMER'
      FOR UPDATE`,
    [row.order_id],
  );
  const rating = ratingRows[0];
  const tipStillOwed = Boolean(
    rating &&
      Number(rating.tip) > 0 &&
      rating.tip_method === "QRIS" &&
      rating.tip_paid === false,
  );

  if (!tipStillOwed) {
    // Sudah lunas lewat Saldo/invoice lain, sudah dibatalkan, atau
    // rating tidak ditemukan — uang yang masuk milik pelanggan lagi.
    const entry = await insertLedger(client, {
      account: `CUSTOMER_WALLET:${row.customer_id}`,
      entry_type: "REFUND",
      ref_type: "REFUND",
      ref_id: row.order_id,
      debit: 0,
      credit: amount,
      idempotency_key: `tip-refund:${merchantOrderId}`,
      description: `Pengembalian tip order ${row.order_id} ke Saldo (invoice QRIS ${merchantOrderId} dibayar setelah tip diselesaikan/dibatalkan)`,
    });
    await client.query(
      `UPDATE tinulung_gateway_tips
          SET status = 'PAID', paid_at = now(),
              gateway_payload = gateway_payload || $2::jsonb
        WHERE id = $1`,
      [row.id, JSON.stringify({ ...(payload || {}), refunded_to_balance: true })],
    );
    return { already: false, refunded: true, ledger_duplicate: entry === null, amount, order_id: row.order_id, driver_id: row.driver_id, customer_id: row.customer_id, gateway: row.gateway };
  }

  const entry = await insertLedger(client, {
    account: `DRIVER_PAYABLE:${row.driver_id}`,
    entry_type: "TIP",
    ref_type: "TIP",
    ref_id: row.order_id,
    debit: 0,
    credit: amount,
    idempotency_key: `tip:${row.order_id}`,
    description: `Tip order ${row.order_id} via QRIS ${row.gateway} (100% untuk driver)`,
  });
  // Tandai lunas di kedua sisi: baris tip + rating penilai.
  await client.query(
    `UPDATE tinulung_gateway_tips
        SET status = 'PAID', paid_at = now(),
            gateway_payload = COALESCE($2, gateway_payload)
      WHERE id = $1`,
    [row.id, payload ? JSON.stringify(payload) : null],
  );
  await client.query(
    `UPDATE tinulung_ratings SET tip_paid = true
      WHERE order_id = $1 AND reviewer_role = 'CUSTOMER'`,
    [row.order_id],
  );
  return { already: false, ledger_duplicate: entry === null, amount, order_id: row.order_id, driver_id: row.driver_id, gateway: row.gateway };
}

// Tandai tip QRIS batal/kedaluwarsa menurut gateway (tanpa mengubah saldo;
// rating tetap tercatat dengan tip_paid=false).
export async function markGatewayTipFailed(client, merchantOrderId, status, payload = null) {
  const { rows } = await client.query(
    `UPDATE tinulung_gateway_tips
        SET status = $2, gateway_payload = COALESCE($3, gateway_payload)
      WHERE merchant_order_id = $1 AND status = 'PENDING'
      RETURNING *`,
    [merchantOrderId, status, payload ? JSON.stringify(payload) : null],
  );
  return rows[0] ?? null;
}
