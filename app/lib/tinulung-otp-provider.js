// Provider pengiriman OTP Tinulung — interface yang bisa diganti.
//
// KONTRAK (pola Kawai0511: providers/otp.provider.interface.ts):
//   sendOtp({ phone, code }) -> { channel }
//   - phone: E.164 (+62...). code: string 6 digit.
//   - TIDAK PERNAH mengembalikan kode ke pemanggil selain meneruskannya
//     ke provider; pemanggil (tinulung-otp.js) yang menyimpan hash-nya.
//   - Lempar Error berkode NOT_CONFIGURED (belum diatur) atau
//     PROVIDER_ERROR (provider menolak / gagal jaringan).
//
// PROVIDER AKTIF: WhatsApp OTP Bakulanku (MessageCentral WhatsAppNow BARU,
// template bakulan_otp) — pola yang sama persis dengan backend Bakulanku
// (backend/src/lib/messagecentral.js: sendWaNowOtp):
//   POST https://whatsapp.messagecentral.com/whatsapp/api/v1/broadcasts/single
//   (fallback /client/v1/broadcasts/single), header X-Project-Id +
//   x-api-key, body multipart: template_id, country_code '62',
//   phone_number (lokal tanpa 0), body_1 = kode.
//   Sukses = responseCode 2000 / 200 / response 'SUCCESS' DAN data.status
//   bukan FAILED/ERROR/REJECTED (11 Des 2026: saat provider gangguan, API
//   tetap menjawab SUCCESS tetapi data.status='FAILED' dan pesan tidak
//   terkirim — tanpa cek ini OTP dianggap terkirim padahal tidak).
// CADANGAN: gateway WhatsApp sendiri (WhatsGateway di VPS Bakulanku,
//   wa.bakulanku.web.id) — dipakai bila WhatsAppNow gagal. URL + API key
//   dibaca dari settings yang sama (wa_gateway_url / wa_gateway_api_key,
//   diisi untuk backend Bakulanku) atau env WA_GATEWAY_URL /
//   WA_GATEWAY_API_KEY. Kosong = tidak ada cadangan.
// Kredensial dibaca dari (urutan):
//   1. tabel `settings` DB Bakulanku, key 'messagecentral_settings'
//      (diisi pemilik di Kelola Toko — DB yang sama dengan Tinulung),
//      field wa_now_project_id / wa_now_api_key / wa_now_template_id;
//   2. env MC_WA_NOW_PROJECT_ID / MC_WA_NOW_API_KEY / MC_WA_NOW_TEMPLATE_ID
//      (atau TINULUNG_WA_NOW_* sebagai alias).
//   Nilai default project/template diambil dari console WhatsAppNow
//   Bakulanku yang terverifikasi 3 Des 2026 (sama seperti backend Bakulanku).
//   API key TIDAK punya default — tanpa itu provider 503 NOT_CONFIGURED.
//   Kredensial TIDAK PERNAH dikembalikan ke klien / ditulis ke log.
//
// CATATAN STATUS (jujur, dari catatan Bakulanku):
//   - MEMORY.md: OTP WhatsApp LIVE 6 Des (Tier 1, template bakulan_otp
//     APPROVED, nomor +1 555-891-2153).
//   - backend Bakulanku 3–4 Des: template bakulan_otp masih FAILED di Meta,
//     kirim WA baru bisa setelah template APPROVED; jalur itu jatuh ke SMS.
//   Dua catatan ini bertentangan; Tinulung TIDAK membuat fallback SMS
//   (perintah tugas: jangan buat SMS baru). Bila pengiriman WhatsApp
//   gagal, endpoint menjawab 502 OTP_SEND_FAILED dengan pesan jelas —
//   pemilik memeriksa status template di console MessageCentral / Meta.
//   Sampai pengiriman pertama terverifikasi live, OTP HP dianggap
//   BELUM TERBUKTI jalan; login Google + email tetap jadi jalur utama.
//
// PROVIDER LOG (dev saja): bila env TINULUNG_OTP_PROVIDER=log, kode hanya
// ditulis ke console server (tidak dikirim ke mana pun). JANGAN aktifkan
// di produksi — kode di log server tetap sensitif. Default: 'whatsapp'.
import { query } from "./tinulung-db.js";

const WA_NOW_BASE = "https://whatsapp.messagecentral.com/whatsapp";
const WA_NOW_DEFAULT_PROJECT_ID = "WA-PROJ-OMQ4WZ6L";
const WA_NOW_DEFAULT_TEMPLATE_ID = "0a79eee3-1dd2-4354-9c9a-8ce7cb4d04aa";

function notConfiguredError(message) {
  const err = new Error(message);
  err.code = "NOT_CONFIGURED";
  return err;
}

function providerError(message, detail = null) {
  const err = new Error(message);
  err.code = "PROVIDER_ERROR";
  err.detail = detail;
  return err;
}

// Baca konfigurasi WhatsAppNow: settings DB dulu, lalu env.
async function getWaNowConfig() {
  let saved = null;
  try {
    const { rows } = await query(
      "SELECT value FROM settings WHERE key = $1 LIMIT 1",
      ["messagecentral_settings"],
    );
    const raw = rows[0]?.value;
    saved = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    saved = null; // tabel settings tidak ada / DB belum siap -> fallback env
  }
  const s = saved && typeof saved === "object" ? saved : {};
  const projectId = String(
    s.wa_now_project_id ||
      process.env.MC_WA_NOW_PROJECT_ID ||
      process.env.TINULUNG_WA_NOW_PROJECT_ID ||
      WA_NOW_DEFAULT_PROJECT_ID,
  ).trim();
  const apiKey = String(
    s.wa_now_api_key ||
      process.env.MC_WA_NOW_API_KEY ||
      process.env.TINULUNG_WA_NOW_API_KEY ||
      "",
  ).trim();
  const templateId = String(
    s.wa_now_template_id ||
      process.env.MC_WA_NOW_TEMPLATE_ID ||
      process.env.TINULUNG_WA_NOW_TEMPLATE_ID ||
      WA_NOW_DEFAULT_TEMPLATE_ID,
  ).trim();
  const gatewayUrl = String(s.wa_gateway_url || process.env.WA_GATEWAY_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const gatewayApiKey = String(
    s.wa_gateway_api_key || process.env.WA_GATEWAY_API_KEY || "",
  ).trim();
  if (!apiKey && !(gatewayUrl && gatewayApiKey)) return null;
  return { projectId, apiKey, templateId, gatewayUrl, gatewayApiKey };
}

async function fetchJson(url, opts) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* bukan JSON */
  }
  return { res, body };
}

// Kirim OTP lewat WhatsAppNow (template bakulan_otp, variabel body_1 = kode).
// mobileNumberLocal = nomor tanpa kode negara dan tanpa 0 (mis. 81234567890).
async function sendWhatsAppOtp({ phone, code }, cfg) {
  const local = String(phone).replace(/\D/g, "").replace(/^62/, "").replace(/^0/, "");
  const doSend = async (path) => {
    const form = new FormData();
    form.append("template_id", cfg.templateId);
    form.append("country_code", "62");
    form.append("phone_number", local);
    form.append("body_1", String(code));
    return fetchJson(`${WA_NOW_BASE}${path}`, {
      method: "POST",
      headers: { "X-Project-Id": cfg.projectId, "x-api-key": cfg.apiKey },
      body: form,
    });
  };
  let { res, body } = await doSend("/api/v1/broadcasts/single");
  if (!res.ok) ({ res, body } = await doSend("/client/v1/broadcasts/single"));
  const pcode = body?.status ?? body?.responseCode ?? body?.code ?? body?.data?.responseCode ?? null;
  const okMsg =
    typeof body?.response === "string" && body.response.toUpperCase() === "SUCCESS";
  // Provider gangguan: HTTP 200 + SUCCESS tetapi data.status='FAILED' dan
  // pesan tidak terkirim (terbukti 11 Des 2026) — anggap gagal kirim.
  const dataStatus = String(body?.data?.status || "").toUpperCase();
  if (["FAILED", "ERROR", "REJECTED"].includes(dataStatus)) {
    throw providerError(
      `Gagal mengirim kode OTP lewat WhatsApp: provider menerima permintaan tetapi pengiriman gagal (status ${dataStatus}).`,
      body,
    );
  }
  if (res.ok && (pcode === 2000 || pcode === "2000" || pcode === 200 || pcode === "200" || okMsg)) {
    return { channel: "whatsapp" };
  }
  const detail = body?.message || body?.errorMessage || body?.error || "";
  throw providerError(
    `Gagal mengirim kode OTP lewat WhatsApp${detail ? `: ${detail}` : ". Template bakulan_otp mungkin belum disetujui Meta atau API key salah — periksa di console MessageCentral."}`,
    body,
  );
}

// Cadangan: gateway WhatsApp sendiri (WhatsGateway di VPS). Teks polos
// lewat POST {gatewayUrl}/api/send.php, header X-API-Key.
async function sendGatewayOtp({ phone, code }, cfg) {
  const to = String(phone).replace(/\D/g, "");
  const { res, body } = await fetchJson(`${cfg.gatewayUrl}/api/send.php`, {
    method: "POST",
    headers: { "X-API-Key": cfg.gatewayApiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      to,
      message: `${code} adalah kode verifikasi Tinulung Anda. Demi keamanan, jangan bagikan kode ini.`,
    }),
  });
  if (res.ok && body?.ok) return { channel: "whatsapp" };
  const detail = body?.error || body?.message || `HTTP ${res.status}`;
  throw providerError(
    `Gagal mengirim kode OTP lewat gateway WhatsApp sendiri: ${detail}`,
    body,
  );
}

// Provider dev: kode hanya ke console server. JANGAN dipakai di produksi.
async function sendLogOtp({ phone, code }) {
  console.warn(
    `[tinulung-otp:log-provider] OTP untuk ${phone} TIDAK dikirim (provider=log, dev saja). Kode hanya ada di log server ini dan tidak boleh diteruskan ke klien.`,
  );
  // Kode tetap ditulis ke log server (bukan respons) supaya alur dev bisa
  // diuji tanpa provider — hapus baris ini bila log server ikut terekspos.
  console.warn(`[tinulung-otp:log-provider] kode dev untuk ${phone}: ${code}`);
  return { channel: "log" };
}

export function otpProviderName() {
  return (process.env.TINULUNG_OTP_PROVIDER || "whatsapp").trim().toLowerCase();
}

// Satu pintu pengiriman OTP. Pilih provider lewat TINULUNG_OTP_PROVIDER.
// Urutan: WhatsAppNow (resmi) -> gateway WhatsApp sendiri (cadangan).
export async function sendOtp({ phone, code }) {
  if (otpProviderName() === "log") return sendLogOtp({ phone, code });
  const cfg = await getWaNowConfig();
  if (!cfg) {
    throw notConfiguredError(
      "Login nomor HP belum diatur — isi API key WhatsAppNow di Kelola Toko (MessageCentral) atau env MC_WA_NOW_API_KEY.",
    );
  }
  const gatewayReady = Boolean(cfg.gatewayUrl && cfg.gatewayApiKey);
  if (cfg.apiKey) {
    try {
      return await sendWhatsAppOtp({ phone, code }, cfg);
    } catch (err) {
      if (!gatewayReady) throw err;
      console.error("[tinulung-otp] WhatsAppNow gagal, alih ke gateway sendiri:", err.message);
    }
  }
  return sendGatewayOtp({ phone, code }, cfg);
}

// Kirim teks WhatsApp polos (notifikasi kontak lama, audit 10) —
// HANYA lewat gateway WhatsApp sendiri; template WhatsAppNow hanya
// bisa mengirim kode OTP, bukan teks bebas, jadi jalur itu tidak
// dipaksakan. Mengembalikan { ok, channel? , reason? } dan TIDAK
// pernah mengklaim terkirim bila gateway belum diatur/gagal.
export async function sendWhatsAppText({ phone, message }) {
  if (otpProviderName() === "log") return { ok: true, channel: "log" };
  const cfg = await getWaNowConfig();
  if (!cfg || !(cfg.gatewayUrl && cfg.gatewayApiKey)) {
    return { ok: false, reason: "WHATSAPP_TEXT_NOT_CONFIGURED" };
  }
  try {
    const to = String(phone).replace(/\D/g, "");
    const { res, body } = await fetchJson(`${cfg.gatewayUrl}/api/send.php`, {
      method: "POST",
      headers: { "X-API-Key": cfg.gatewayApiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ to, message }),
    });
    if (res.ok && body?.ok) return { ok: true, channel: "whatsapp" };
    return { ok: false, reason: body?.error || body?.message || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}
