// Auth backend Tinulung — sesi server-side + RBAC (menggantikan klaim
// header localStorage yang lama).
//
// SEBELUMNYA (JANGAN dipakai lagi): identitas diklaim klien lewat header
// `x-tinulung-user` / `x-tinulung-driver` (JSON dari localStorage) dan
// `x-admin-pin` per-request. Siapa pun bisa memalsukan header itu dan
// mengaku sebagai pelanggan/driver lain — anti-IDOR di route memang
// menahan, tapi identitasnya sendiri tidak pernah dibuktikan.
//
// SEKARANG:
//   - Sesi dibuat di server (tabel tinulung_sessions, migrasi 002):
//     token acak 32 byte; yang disimpan di DB hanya HASH SHA-256-nya.
//   - Token dikirim sebagai cookie httpOnly (bukan localStorage):
//     `tinulung_session` (access, 60 menit) + `tinulung_refresh`
//     (refresh, 30 hari, dirotasi tiap dipakai — pola Kawai: access
//     15 mnt / refresh 30 hari; access dilonggarkan ke 60 mnt untuk UX web).
//   - Cookie: HttpOnly, SameSite=Lax, Path=/, Secure bila production.
//     JavaScript klien TIDAK BISA membaca token (tahan XSS pencuri token).
//   - RBAC: CUSTOMER / DRIVER / ADMIN / MERCHANT. Satu sesi satu peran.
//     * CUSTOMER: user tinulung_users.id (uuid) = customer_id order.
//     * DRIVER: sesi membawa driver_id (uuid tinulung_drivers) untuk
//       anti-IDOR — driver hanya trip yang ditugaskan padanya.
//     * MERCHANT: pemilik warung T-Food (portal merchant.tinulung.web.id,
//       Batch A 11 Des 2026); outletnya di tinulung_food_merchants
//       dengan owner_user_id = user.id (anti-IDOR di query pemilik).
//       Sesi MERCHANT hanya diterbitkan jalur portal merchant
//       (daftar / merchant-otp / merchant-password) — jalur pelanggan
//       umum (OTP/email/Google) menolak akun MERCHANT dan mengarahkan
//       ke portal merchant.
//     * ADMIN: sesi dari PIN admin (env TINULUNG_ADMIN_PIN, diverifikasi
//       sekali di POST /api/tinulung/auth/admin); baris user admin dibuat
//       saat itu dengan id tetap ADMIN_USER_ID di bawah.
//   - Jalur masuk (semua membuat sesi yang sama):
//     * OTP nomor HP (WhatsApp) — lihat tinulung-otp.js.
//     * Google — id_token diverifikasi ke Google di server (aud/iss/exp).
//     * Email + kata sandi — kata sandi disimpan scrypt hash, min 8 karakter.
//     * PIN admin — hanya untuk membuat sesi ADMIN.
//   - Semua helper di sini ASYNC (butuh DB) — route WAJIB `await`:
//       const auth = await requireCustomer(request);
//       if (auth.error) return auth.error;
//     Bentuk hasil dipertahankan sedekat mungkin dengan yang lama supaya
//     route tidak berubah total: auth.customer (role CUSTOMER),
//     auth.driver { id: driver_id, name } (role DRIVER),
//     auth.user (baris user lengkap), auth.session, auth.admin (boolean).
//   - getCustomer/getDriver/isAdmin lama tetap ada (async) untuk route
//     yang hanya butuh pemeriksaan sebagian — tapi JANGAN pakai header
//     klaim lagi; semuanya baca cookie sesi.
import crypto from "crypto";
import { fail, awardSignupBonus } from "./tinulung-helpers.js";
import { query, withTransaction } from "./tinulung-db.js";
import { getServerLang } from "./i18n/server.js";
import { serverErr } from "./i18n/server-errors.js";
import { checkDeviceBlocklist, recordDeviceSignal, accountBlockedError } from "./tinulung-fake-order.js";
import {
  checkLoginRateLimit,
  recordLoginFailure,
  recordLoginSuccess,
  normalizeLoginIdentifier,
} from "./tinulung-auth-rate-limit.js";

// Bahasa aktif untuk pesan error yang dilihat pengguna (i18n,
// tindak lanjut 10 Des 2026): dibaca dari cookie 'tinulung-lang'
// lewat getServerLang() batch pertama — di dalam lib ini supaya
// semua route yang memakai guard tidak perlu meneruskannya satu
// per satu (53 call site). Dipakai requireAuth/requireDriver/
// requireAdmin; loginByEmail menerima lang dari route pemanggilnya
// (hanya 1 route) karena ia tidak menerima request.

export const SESSION_COOKIE = "tinulung_session";
export const REFRESH_COOKIE = "tinulung_refresh";
export const ACCESS_TTL_SECONDS = 60 * 60; // 60 menit
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 hari

// Id tetap baris user admin (dibuat saat login PIN pertama — lihat
// ensureAdminUser). Bukan kredensial; PIN-nya tetap env TINULUNG_ADMIN_PIN.
export const ADMIN_USER_ID = "00000000-0000-4000-8000-000000000001";

export const GOOGLE_CLIENT_ID =
  process.env.TINULUNG_GOOGLE_CLIENT_ID ||
  process.env.NEXT_PUBLIC_TINULUNG_GOOGLE_CLIENT_ID ||
  "984234102176-0ppu0v7o6oqj1olrh0hqed5dj4t5po68.apps.googleusercontent.com";

// ---------- token & hash ----------

function randomToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

// ---------- kata sandi (scrypt, tanpa dependensi baru) ----------
// Format: scrypt$<salt hex 32>$<hash hex 128>.
// Batas panjang kata sandi di server (audit #6): min 8 ditegakkan di
// jalur daftar/reset, maks 128 di daftar DAN masuk — kata sandi
// raksasa tidak boleh membebani scrypt, dan batas yang sama dengan
// MAX_PASSWORD_LENGTH di tinulung-password-reset.js (128).
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  try {
    if (String(password ?? "").length > PASSWORD_MAX_LENGTH) return false;
    const [, salt, hash] = String(stored || "").split("$");
    if (!salt || !hash) return false;
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hash, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// Hash dummy untuk menyamakan waktu respons masuk: akun tidak ada /
// belum punya kata sandi tetap menjalankan satu scrypt, supaya
// keberadaan akun tidak bisa ditebak dari kecepatan respons.
const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString("hex"));
export function verifyPasswordOrDummy(password, stored) {
  if (!stored) {
    verifyPassword(password, DUMMY_PASSWORD_HASH);
    return false;
  }
  return verifyPassword(password, stored);
}

// ---------- cookie ----------

function parseCookies(request) {
  const header = request.headers.get("cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function cookieHeader(name, value, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

// Tempelkan dua cookie sesi ke respons (Response dari ok()/fail()).
export function attachSessionCookies(response, { accessToken, refreshToken }) {
  response.headers.append(
    "Set-Cookie",
    cookieHeader(SESSION_COOKIE, accessToken, ACCESS_TTL_SECONDS),
  );
  response.headers.append(
    "Set-Cookie",
    cookieHeader(REFRESH_COOKIE, refreshToken, REFRESH_TTL_SECONDS),
  );
  return response;
}

export function clearSessionCookies(response) {
  response.headers.append("Set-Cookie", cookieHeader(SESSION_COOKIE, "", 0));
  response.headers.append("Set-Cookie", cookieHeader(REFRESH_COOKIE, "", 0));
  return response;
}

// ---------- sesi ----------

// Buat sesi baru (access + refresh) untuk user. Mengembalikan token MENTAH
// (hanya untuk dikirim sekali lewat cookie) + baris sesi.
export async function createSession(
  { userId, role, driverId = null, userAgent = null, ip = null, deviceId = null, fingerprint = null },
  client = null,
) {
  // Anti fake-order: akun terblokir / perangkat terblokir tidak
  // pernah mendapat sesi (semua jalur login melewati sini).
  if (role !== "ADMIN") {
    try {
      const { rows: u } = await (client ? client.query.bind(client) : query)(
        "SELECT blocked_at FROM tinulung_users WHERE id = $1 LIMIT 1", [userId]);
      if (u[0]?.blocked_at) throw accountBlockedError();
    } catch (err) {
      if (err.code === "ACCOUNT_BLOCKED") throw err;
      if (!(err.code === "42703" || err.code === "42P01")) throw err;
    }
    const decision = await checkDeviceBlocklist({ deviceId, fingerprint, ip }, client);
    if (decision.blocked) throw accountBlockedError();
    await recordDeviceSignal({ userId, deviceId, fingerprint, ip, context: "login" }, client);
  }
  const q = client
    ? (text, params) => client.query(text, params)
    : (text, params) => query(text, params);
  const accessToken = randomToken();
  const refreshToken = randomToken();
  const { rows } = await q(
    `INSERT INTO tinulung_sessions
       (user_id, role, driver_id, token_hash, refresh_token_hash,
        expires_at, refresh_expires_at, user_agent, ip_address)
     VALUES ($1,$2,$3,$4,$5,
        now() + interval '${ACCESS_TTL_SECONDS} seconds',
        now() + interval '${REFRESH_TTL_SECONDS} seconds',
        $6,$7)
     RETURNING *`,
    [userId, role, driverId, sha256Hex(accessToken), sha256Hex(refreshToken), userAgent, ip],
  );
  return { accessToken, refreshToken, session: rows[0] };
}

export async function revokeSession(sessionId) {
  await query("UPDATE tinulung_sessions SET revoked_at = now() WHERE id = $1", [
    sessionId,
  ]).catch(() => {});
}

// Baca sesi dari cookie `tinulung_session`. null = tidak ada / kedaluwarsa /
// dicabut. Mengembalikan { session, user } dengan user = baris tinulung_users
// + driver_id dari sesi.
export async function getSession(request) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const { rows } = await query(
    `SELECT s.*, u.id AS user_id, u.role AS user_role, u.name, u.email,
            u.phone, u.google_sub, u.email_verified, u.phone_verified, u.blocked_at,
            d.driver_code AS driver_code
       FROM tinulung_sessions s
       JOIN tinulung_users u ON u.id = s.user_id
       LEFT JOIN tinulung_drivers d ON d.id = s.driver_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
      LIMIT 1`,
    [sha256Hex(token)],
  );
  const row = rows[0];
  if (!row) return null;
  // Perbarui last_used_at (best-effort; gagal pun sesi tetap sah).
  query("UPDATE tinulung_sessions SET last_used_at = now() WHERE id = $1", [
    row.id,
  ]).catch(() => {});
  const user = {
    id: row.user_id,
    role: row.user_role,
    name: row.name,
    email: row.email,
    phone: row.phone,
    google_sub: row.google_sub,
    email_verified: row.email_verified,
    phone_verified: row.phone_verified,
    driver_id: row.driver_id,
    driver_code: row.driver_code ?? null,
    blocked_at: row.blocked_at ?? null,
  };
  return { session: row, user };
}

// Rotasi refresh token: refresh lama dicabut, sesi baru dibuat.
// Mengembalikan token baru atau null bila refresh tidak sah.
// ATOMIK (inspeksi #36): pencabutan bersyarat (refresh_token_hash +
// belum dicabut + belum kedaluwarsa) dan pembuatan sesi pengganti
// dalam satu transaksi — dua refresh bersamaan dengan token yang
// sama, hanya satu yang menang; yang kalah menerima null (401),
// bukan sesi kedua dari refresh token yang sama.
export async function refreshSession(request) {
  const cookies = parseCookies(request);
  const token = cookies[REFRESH_COOKIE];
  if (!token) return null;
  const ua = request.headers.get("user-agent");
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE tinulung_sessions s SET revoked_at = now()
        WHERE s.refresh_token_hash = $1
          AND s.revoked_at IS NULL
          AND s.refresh_expires_at > now()
        RETURNING s.*`,
      [sha256Hex(token)],
    );
    const row = rows[0];
    if (!row) return null;
    // createSession memeriksa blocked_at + daftar blokir perangkat.
    return createSession(
      {
        userId: row.user_id,
        role: row.role,
        driverId: row.driver_id,
        userAgent: ua,
        ip,
      },
      client,
    );
  });
}

// Cabut sesi dari cookie access DAN/ATAU refresh (logout, inspeksi
// #36): access yang sudah kedaluwarsa tidak boleh membuat refresh
// 30 hari tetap hidup. Mencabut baris sesi yang cocok dengan salah
// satu hash; selalu berhasil diam-diam (logout tidak boleh gagal).
export async function revokeSessionByRequest(request) {
  const cookies = parseCookies(request);
  const hashes = [cookies[SESSION_COOKIE], cookies[REFRESH_COOKIE]]
    .filter(Boolean)
    .map(sha256Hex);
  if (hashes.length === 0) return;
  await query(
    `UPDATE tinulung_sessions SET revoked_at = now()
      WHERE revoked_at IS NULL
        AND (token_hash = ANY($1) OR refresh_token_hash = ANY($1))`,
    [hashes],
  ).catch(() => {});
}

// ---------- user (upsert per jalur masuk) ----------

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    role: user.role,
    name: user.name ?? null,
    email: user.email ?? null,
    phone: user.phone ?? null,
    driver_id: user.driver_id ?? null,
    // Kode pendek TL-xxxx untuk tampilan driver (12 Des 2026);
    // null untuk bukan driver / sesi lama tanpa join.
    driver_code: user.driver_code ?? null,
  };
}

function requestMeta(request) {
  return {
    userAgent: request.headers.get("user-agent"),
    ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
  };
}

// Login OTP HP: cari/buat user dari nomor. Bila nomor itu terdaftar sebagai
// driver (tinulung_drivers.phone), sesi berperan DRIVER dan driver.user_id
// ditautkan ke user ini; bila tidak, CUSTOMER. Satu nomor = satu akun;
// driver yang mau memesan sebagai pelanggan memakai login Google/email.
export async function findOrCreateUserByPhone(phone, name = null) {
  // Audit #5 (pra-pembajakan): akun pelanggan lama yang mengklaim
  // nomor ini TANPA bukti kepemilikan (phone_verified = false tapi
  // sudah punya email/kata sandi — pola daftar email lama yang
  // menyimpan nomor dari body) TIDAK BOLEH dimasuki pemilik nomor:
  // pendaftarnya tahu kata sandi akun itu, jadi menggabungkan OTP
  // pemilik nomor ke akun tersebut menyerahkan akun hasil gabungan
  // ke pendaftar. Lepaskan klaim nomornya (akun emailnya tetap utuh
  // untuk pendaftarnya), lalu pemilik nomor membuat akun bersih di
  // bawah. Akun DRIVER/MERCHANT tidak disentuh: pendaftaran mereka
  // sudah mewajibkan OTP REGISTRATION untuk nomor itu (flag
  // phone_verified driver baru true setelah login OTP pertama).
  await query(
    `UPDATE tinulung_users
        SET phone = NULL, updated_at = now()
      WHERE phone = $1 AND role = 'CUSTOMER' AND phone_verified = false
        AND (email IS NOT NULL OR password_hash IS NOT NULL)`,
    [phone],
  );
  // Deterministik bila (sebelum migrasi 045) ada baris driver dobel
  // untuk nomor yang sama: yang paling dulu terdaftar yang dipakai,
  // bukan baris acak tergantung rencana query.
  const driverRes = await query(
    "SELECT * FROM tinulung_drivers WHERE phone = $1 ORDER BY created_at ASC, id ASC LIMIT 1",
    [phone],
  );
  const driver = driverRes.rows[0] ?? null;
  const { rows } = await query(
    `INSERT INTO tinulung_users (role, name, phone, phone_verified)
     VALUES ($1, $2, $3, true)
     ON CONFLICT (phone) WHERE phone IS NOT NULL
     DO UPDATE SET
       phone_verified = true,
       name = COALESCE(tinulung_users.name, EXCLUDED.name),
       role = CASE
         WHEN tinulung_users.role = 'MERCHANT' THEN 'MERCHANT'
         WHEN $4 THEN 'DRIVER'
         ELSE tinulung_users.role
       END,
       updated_at = now()
     RETURNING *, (xmax = 0) AS _inserted`,
    [driver ? "DRIVER" : "CUSTOMER", name, phone, Boolean(driver)],
  );
  const user = rows[0];
  // Akun BARU (xmax = 0: baris ter-insert, bukan hasil konflik) + pelanggan
  // -> bonus daftar +100 poin. Akun lama TIDAK dapat bonus retroaktif.
  // Best-effort: gagal catat (mis. tabel poin belum ada) tidak boleh
  // menggagalkan login/daftar.
  const inserted = user._inserted;
  delete user._inserted;
  if (inserted && user.role === "CUSTOMER") {
    try {
      await awardSignupBonus(query, user.id);
    } catch (err) {
      console.error("[tinulung] gagal memberi bonus daftar", user.id, err.message);
    }
  }
  if (driver && user.role !== "MERCHANT" && driver.user_id !== user.id) {
    await query("UPDATE tinulung_drivers SET user_id = $1 WHERE id = $2", [
      user.id,
      driver.id,
    ]).catch(() => {});
  }
  return { user, driver };
}

// Login Google: verifikasi id_token ke Google di server, lalu cari/buat
// user dari google_sub (email sebagai fallback bila sub belum tercatat).
export async function verifyGoogleIdToken(idToken) {
  if (!idToken || typeof idToken !== "string") return null;
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  let info;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    info = await res.json();
  } catch {
    return null;
  }
  if (!info || info.aud !== GOOGLE_CLIENT_ID) return null;
  if (!["accounts.google.com", "https://accounts.google.com"].includes(info.iss)) return null;
  if (info.exp && Number(info.exp) * 1000 < Date.now()) return null;
  if (!info.sub || !info.email) return null;
  // Audit #5: email Google WAJIB terverifikasi. Tanpa ini, akun
  // Google dengan email belum terverifikasi bisa menautkan diri ke
  // akun Tinulung milik pemilik email sebenarnya (penautan berbasis
  // email di findOrCreateUserByGoogle + route google/link).
  const emailVerified = info.email_verified === "true" || info.email_verified === true;
  if (!emailVerified) return null;
  return {
    sub: info.sub,
    email: String(info.email).toLowerCase(),
    name: info.name || null,
    email_verified: true,
  };
}

// Error berkode untuk akun berperan portal (DRIVER/MERCHANT) yang
// mencoba masuk lewat Google pelanggan — route memetakannya ke
// pesan + alamat portal yang benar (inspeksi #37).
function portalRoleError(role) {
  const err = new Error(
    role === "DRIVER" ? "DRIVER_PORTAL_REQUIRED" : "MERCHANT_PORTAL_REQUIRED",
  );
  err.code =
    role === "DRIVER" ? "DRIVER_PORTAL_REQUIRED" : "MERCHANT_PORTAL_REQUIRED";
  err.portalUrl =
    role === "DRIVER"
      ? "https://driver.tinulung.web.id/masuk"
      : "https://merchant.tinulung.web.id/masuk";
  return err;
}

export async function findOrCreateUserByGoogle(profile) {
  try {
    const { rows } = await query(
      `INSERT INTO tinulung_users (role, name, email, google_sub, email_verified)
       VALUES ('CUSTOMER', $1, $2, $3, $4)
       ON CONFLICT (google_sub) WHERE google_sub IS NOT NULL
       DO UPDATE SET
         name = COALESCE(tinulung_users.name, EXCLUDED.name),
         email_verified = EXCLUDED.email_verified OR tinulung_users.email_verified,
         updated_at = now()
       RETURNING *, (xmax = 0) AS _inserted`,
      [profile.name, profile.email, profile.sub, profile.email_verified],
    );
    if (rows[0]) {
      // Akun DRIVER/MERCHANT tidak diterbitkan sesi pelanggan dari
      // Google (inspeksi #37): lempar kode portal supaya route
      // mengarahkan ke portal masing-masing — bukan sesi DRIVER
      // tanpa driver_id yang buntu 403, bukan 500 untuk merchant.
      if (rows[0].role !== "CUSTOMER") throw portalRoleError(rows[0].role);
      // Akun BARU (xmax = 0) -> bonus daftar +100 poin (best-effort;
      // akun lama tidak dapat bonus retroaktif).
      const user = rows[0];
      const inserted = user._inserted;
      delete user._inserted;
      if (inserted && user.role === "CUSTOMER") {
        try {
          await awardSignupBonus(query, user.id);
        } catch (err) {
          console.error("[tinulung] gagal memberi bonus daftar", user.id, err.message);
        }
      }
      return user;
    }
  } catch (err) {
    // Bukan konflik google_sub (mis. email sudah terdaftar di akun lain)
    // -> jatuh ke penautan di bawah; error lain dilempar lagi.
    if (err.code !== "23505") throw err;
  }
  // Email sudah terdaftar di akun lain (mis. daftar email dulu, lalu
  // Google dengan email sama): penautan hanya aman bila kepemilikan
  // email akun itu sudah terbukti sebelumnya. Audit #5:
  //   - email_verified = true  -> tautkan seperti biasa.
  //   - email belum terverifikasi TAPI nomor HP sudah terverifikasi
  //     (akun OTP/driver yang mengklaim email ini tanpa bukti):
  //     dua identitas terbukti berbeda bisa bertabrakan — JANGAN
  //     gabungkan otomatis. Pemilik akun masuk lewat OTP/kata sandi
  //     lalu menautkan Google sendiri di Keamanan Akun (route
  //     google/link, dengan sesi aktif). Lempar GOOGLE_LINK_CONFLICT.
  //   - email + HP sama-sama belum terverifikasi (akun daftar email
  //     yang belum membuktikan apa pun — pola pra-pembajakan):
  //     pemilik email yang kini terbukti lewat Google menang, tapi
  //     kredensial pendaftar lama dinetralkan: kata sandi dihapus,
  //     klaim nomor HP dilepas, semua sesi lama dicabut. Pendaftar
  //     lama tidak lagi bisa masuk ke akun hasil penautan.
  const byEmail = await query(
    "SELECT * FROM tinulung_users WHERE lower(email) = $1 LIMIT 1",
    [profile.email],
  );
  if (byEmail.rows.length > 0) {
    const existing = byEmail.rows[0];
    // Akun DRIVER/MERCHANT tidak masuk lewat Google pelanggan —
    // portal masing-masing punya jalur masuknya sendiri (OTP/kata
    // sandi); arahkan ke sana (inspeksi #37).
    if (existing.role !== "CUSTOMER") throw portalRoleError(existing.role);
    // Sudah tertaut ke akun Google LAIN: jangan timpa diam-diam.
    if (existing.google_sub && existing.google_sub !== profile.sub) {
      const err = new Error("GOOGLE_LINK_CONFLICT");
      err.code = "GOOGLE_LINK_CONFLICT";
      throw err;
    }
    // Akun DRIVER: nomor HP-nya terbukti lewat OTP pendaftaran
    // walau flag phone_verified bisa masih false — perlakukan sama
    // seperti phone_verified (jangan netralkan/gabungkan otomatis).
    if (!existing.email_verified && (existing.phone_verified || existing.role !== "CUSTOMER")) {
      const err = new Error("GOOGLE_LINK_CONFLICT");
      err.code = "GOOGLE_LINK_CONFLICT";
      throw err;
    }
    const neutralize = !existing.email_verified;
    const linked = await query(
      `UPDATE tinulung_users
          SET google_sub = $1,
              email_verified = true,
              password_hash = CASE WHEN $4 THEN NULL ELSE password_hash END,
              phone = CASE WHEN $4 THEN NULL ELSE phone END,
              name = COALESCE(name, $3), updated_at = now()
        WHERE id = $2 RETURNING *`,
      [profile.sub, existing.id, profile.name, neutralize],
    );
    if (neutralize) {
      // Cabut sesi pendaftar lama (best-effort; penautan tetap sah
      // bila pencabutan gagal, kata sandinya sudah terhapus).
      await query(
        `UPDATE tinulung_sessions SET revoked_at = now()
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [existing.id],
      ).catch(() => {});
    }
    return linked.rows[0];
  }
  return null;
}

// Email + kata sandi. mode 'daftar': buat akun (email belum terpakai).
// mode 'masuk': verifikasi kata sandi akun yang sudah ada.
// lang: bahasa pesan error (kamus srv.*, default "id") — diteruskan
// route pemanggil (POST /auth/email sudah membaca getServerLang()).
// ip: IP klien untuk rate limit masuk (audit #6; route meneruskan
// clientIp(request)). phone SENGAJA tidak lagi disimpan saat daftar
// (audit #5): nomor dari body belum terbukti milik pendaftar, dan
// menyimpannya mengikat nomor orang lain ke akun ini (pemilik nomor
// yang masuk OTP akan tergabung ke akun pendaftar). Nomor HP hanya
// terikat setelah OTP terbukti — pelanggan menambahkannya lewat
// ganti nomor di profil (OTP PHONE_CHANGE, tinulung-profile.js).
export async function loginByEmail({ mode, email, password, name = null, lang = "id", ip = null }) {
  const mail = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
    return { error: fail(serverErr(lang, "srv.auth.invalid_email"), 400, "INVALID_EMAIL") };
  }
  if (!password || String(password).length < PASSWORD_MIN_LENGTH) {
    return { error: fail(serverErr(lang, "srv.auth.invalid_password"), 400, "INVALID_PASSWORD") };
  }
  if (String(password).length > PASSWORD_MAX_LENGTH) {
    return { error: fail(serverErr(lang, "srv.auth.password_too_long"), 400, "INVALID_PASSWORD") };
  }
  if (mode === "daftar") {
    const existing = await query(
      "SELECT id FROM tinulung_users WHERE lower(email) = $1 LIMIT 1",
      [mail],
    );
    if (existing.rows.length > 0) {
      return { error: fail(serverErr(lang, "srv.auth.email_taken"), 409, "EMAIL_TAKEN") };
    }
    try {
      const { rows } = await query(
        `INSERT INTO tinulung_users (role, name, email, password_hash)
         VALUES ('CUSTOMER', $1, $2, $3) RETURNING *`,
        [name, mail, hashPassword(password)],
      );
      const user = rows[0];
      // INSERT biasa = selalu akun baru -> bonus daftar +100 poin
      // (best-effort; gagal catat tidak menggagalkan pendaftaran).
      if (user.role === "CUSTOMER") {
        try {
          await awardSignupBonus(query, user.id);
        } catch (err) {
          console.error("[tinulung] gagal memberi bonus daftar", user.id, err.message);
        }
      }
      return { user };
    } catch (err) {
      if (err.code === "23505") {
        return { error: fail(serverErr(lang, "srv.auth.email_taken"), 409, "EMAIL_TAKEN") };
      }
      throw err;
    }
  }
  // Masuk: rate limit per akun + IP diperiksa SEBELUM verifikasi
  // (audit #6) — kunci berdasarkan email yang dikirim, ada/tidak
  // ada akunnya, jadi 429 tidak membocorkan keberadaan akun.
  const accountKey = normalizeLoginIdentifier(mail);
  const limited = await checkLoginRateLimit({
    scope: "password",
    accountKey,
    ip,
    lang,
  });
  if (limited) return limited;
  const { rows } = await query(
    "SELECT * FROM tinulung_users WHERE lower(email) = $1 LIMIT 1",
    [mail],
  );
  const user = rows[0];
  // verifyPasswordOrDummy: akun tidak ada / tanpa kata sandi tetap
  // menjalankan scrypt (anti-enumerasi lewat waktu respons).
  if (!user || !verifyPasswordOrDummy(password, user.password_hash)) {
    await recordLoginFailure({ scope: "password", accountKey, ip });
    return { error: fail(serverErr(lang, "srv.auth.invalid_credentials"), 401, "INVALID_CREDENTIALS") };
  }
  // Kata sandi terbukti: reset penghitung akun (termasuk untuk akun
  // MERCHANT di bawah — kredensialnya benar, hanya jalurnya salah).
  await recordLoginSuccess({ scope: "password", accountKey });
  // Kata sandi benar tapi akun MERCHANT: jangan terbitkan sesi dari
  // jalur pelanggan — arahkan ke portal merchant.
  if (user.role === "MERCHANT") {
    return { error: fail(serverErr(lang, "srv.merchant.use_portal"), 403, "MERCHANT_PORTAL_REQUIRED") };
  }
  return { user };
}

// ---------- admin PIN ----------

export async function ensureAdminUser() {
  const { rows } = await query(
    `INSERT INTO tinulung_users (id, role, name)
     VALUES ($1, 'ADMIN', 'Admin Tinulung')
     ON CONFLICT (id) DO NOTHING RETURNING *`,
    [ADMIN_USER_ID],
  );
  if (rows.length > 0) return rows[0];
  const existing = await query("SELECT * FROM tinulung_users WHERE id = $1 LIMIT 1", [
    ADMIN_USER_ID,
  ]);
  return existing.rows[0];
}

// PIN admin benar? Bandingkan timing-safe dengan env. PIN TIDAK PERNAH
// disimpan di DB / dikembalikan ke klien.
export function verifyAdminPin(pin) {
  const expected = process.env.TINULUNG_ADMIN_PIN;
  if (!expected || !pin || String(pin).length > 128) return false;
  const a = Buffer.from(String(pin));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- guard route (async — WAJIB await) ----------

function authError(message, status, code) {
  return { error: fail(message, status, code) };
}

// Sesi apa pun (CUSTOMER/DRIVER/ADMIN/MERCHANT). Bentuk hasil:
// { user, session, admin, customer?, driver?, merchant? }
export async function requireAuth(request, allowedRoles = null) {
  const lang = await getServerLang();
  let found;
  try {
    found = await getSession(request);
  } catch (err) {
    // DB belum dikonfigurasi -> 503 (bukan 401), supaya jelas.
    // Pesan ke pengguna tetap ramah — tanpa nama env/tabel.
    if (err && err.code === "DB_NOT_CONFIGURED") {
      return authError(
        serverErr(lang, "srv.common.db_not_configured"),
        503,
        "DB_NOT_CONFIGURED",
      );
    }
    throw err;
  }
  if (!found) {
    return authError(serverErr(lang, "srv.auth.unauthorized"), 401, "UNAUTHORIZED");
  }
  const { user, session } = found;
  if (user.blocked_at && user.role !== "ADMIN") {
    return authError(serverErr(lang, "srv.auth.account_blocked"), 403, "ACCOUNT_BLOCKED");
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return authError(serverErr(lang, "srv.auth.forbidden"), 403, "FORBIDDEN");
  }
  const out = { user, session, admin: user.role === "ADMIN" };
  if (user.role === "CUSTOMER") out.customer = { ...user };
  if (user.role === "DRIVER") {
    out.driver = { id: user.driver_id, name: user.name, user_id: user.id };
  }
  if (user.role === "MERCHANT") {
    out.merchant = { user_id: user.id, name: user.name };
  }
  return out;
}

export async function requireCustomer(request) {
  return requireAuth(request, ["CUSTOMER"]);
}

export async function requireDriver(request) {
  const auth = await requireAuth(request, ["DRIVER"]);
  // Aksi driver (terima tawaran, update lokasi) butuh driver_id nyata.
  if (!auth.error && !auth.user.driver_id) {
    const lang = await getServerLang();
    return authError(
      serverErr(lang, "srv.auth.driver_not_linked"),
      403,
      "DRIVER_NOT_LINKED",
    );
  }
  return auth;
}

// Pemilik warung T-Food (portal merchant). Outlet diambil per
// owner_user_id = user.id di route/lib merchant (anti-IDOR).
export async function requireMerchant(request) {
  return requireAuth(request, ["MERCHANT"]);
}

// Pelanggan ATAU driver (chat, SOS, rating, riwayat, dispatch).
export async function requireCustomerOrDriver(request) {
  return requireAuth(request, ["CUSTOMER", "DRIVER"]);
}

export async function requireAdmin(request) {
  const pin = process.env.TINULUNG_ADMIN_PIN;
  if (!pin) {
    const lang = await getServerLang();
    return authError(
      serverErr(lang, "srv.auth.admin_not_configured"),
      503,
      "ADMIN_NOT_CONFIGURED",
    );
  }
  return requireAuth(request, ["ADMIN"]);
}

// Pembaca sesi (async). Dipakai route yang butuh tahu peran tanpa menolak
// langsung — mis. serialisasi order (admin lihat snapshot lengkap).
export async function getSessionUser(request) {
  const found = await getSession(request);
  return found?.user ?? null;
}

export async function getCustomer(request) {
  const user = await getSessionUser(request);
  return user && user.role === "CUSTOMER" ? user : null;
}

export async function getDriver(request) {
  const user = await getSessionUser(request);
  if (!user || user.role !== "DRIVER" || !user.driver_id) return null;
  return { id: user.driver_id, name: user.name, user_id: user.id };
}

export async function getMerchant(request) {
  const user = await getSessionUser(request);
  if (!user || user.role !== "MERCHANT") return null;
  return { user_id: user.id, name: user.name };
}

export async function isAdmin(request) {
  const user = await getSessionUser(request);
  return Boolean(user && user.role === "ADMIN");
}

export { requestMeta };
