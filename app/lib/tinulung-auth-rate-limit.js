// Pembatas percobaan masuk (rate limit + lockout bertahap) —
// perbaikan audit #6 (11 Des 2026): login kata sandi pelanggan/
// driver/merchant dan PIN admin sebelumnya TANPA pembatas percobaan,
// sehingga kata sandi/PIN bisa ditebak tanpa batas (brute force).
//
// Disimpan di DB (tabel tinulung_auth_rate_limits, migrasi 043),
// BUKAN memori proses — deployment serverless punya banyak instance,
// penghitung di memori tidak akan konsisten antar-instance.
//
// Cara kerja:
//   - Dua penghitung per percobaan gagal: per AKUN (identifier yang
//     dikirim pemanggil — email/nomor HP ternormalisasi) dan per IP.
//     Kunci disimpan sebagai HASH SHA-256 (scope + jenis + nilai),
//     jadi tabel tidak menyimpan email/nomor/IP mentah.
//   - Penghitung akun dipakai BERSAMA jalur kata sandi pelanggan,
//     driver, dan merchant (scope 'password'): menebak lewat endpoint
//     lain tidak menghindar dari batas akun yang sama.
//   - PIN admin hanya per IP (scope 'admin-pin', tanpa penghitung
//     akun global): akun admin hanya satu, penghitung global akan
//     memungkinkan penyerang mengunci pemilik dari IP mana pun.
//     Dari IP pemilik sendiri lockout tetap bertahap dan pulih
//     sendiri (maks 60 menit); percobaan selama terkunci TIDAK
//     dicatat, jadi lockout tidak pernah diperpanjang oleh serangan.
//   - Lockout bertahap: setelah ambang kegagalan, kunci
//     base * 2^(gagal-ambang) menit, dibatasi cap. Penghitung luruh
//     (decay): kegagalan baru setelah >1 jam tanpa kegagalan memulai
//     hitungan dari 1 lagi. Masuk berhasil menghapus penghitung akun
//     (penghitung IP dibiarkan luruh sendiri).
//   - Pemeriksaan kunci dilakukan SEBELUM verifikasi kredensial dan
//     berdasarkan identifier yang DIKIRIM (ada/tidak ada akunnya),
//     jadi respons 429 tidak membocorkan keberadaan akun.
//   - Bila tabel belum ada (migrasi 043 belum diterapkan, SQLSTATE
//     42P01): FAIL-OPEN dengan log error — login sah tidak boleh
//     rusak hanya karena migrasi tertinggal; perlindungan aktif
//     begitu migrasi diterapkan. Error DB lain tetap dilempar.
import crypto from "crypto";
import { fail, normalizePhone } from "./tinulung-helpers.js";
import { query } from "./tinulung-db.js";
import { serverErr } from "./i18n/server-errors.js";

// Kebijakan per scope. Angka (dilaporkan ke pemilik):
//   password : akun 5 gagal -> kunci 1,2,4,8,16, maks 30 menit;
//              IP   20 gagal -> kunci 5,10,20,40, maks 60 menit
//              (ambang IP longgar: banyak pelanggan sah berbagi IP
//              NAT operator seluler).
//   admin-pin: IP saja, 5 gagal -> kunci 5,10,20,40, maks 60 menit.
//   otp-send : IP saja, 5 permintaan kirim kode OTP (SEMUA
//              purpose: login, pendaftaran, reset, ganti nomor/
//              email — audit 9; sebelumnya hanya pendaftaran)
//              dalam jendela luruh 60 menit -> kunci 60 menit.
//              Satu ember bersama antar-purpose supaya memutar
//              purpose tidak menggandakan jatah IP. Batas per
//              nomor di tinulung-otp.js (5/jam + cooldown) tidak
//              menghentikan satu IP memutar banyak nomor untuk
//              membanjiri WhatsApp nomor orang lain; ambang 5
//              per keputusan pemilik (12 Des 2026 19:45 WIB),
//              dan percobaan selama
//              terkunci tidak dicatat sehingga kunci tidak pernah
//              diperpanjang serangan. Tabel + hash kunci sama,
//              tanpa migrasi baru (scope teks bebas).
export const RATE_LIMIT_POLICIES = {
  password: {
    account: { threshold: 5, baseMinutes: 1, capMinutes: 30 },
    ip: { threshold: 20, baseMinutes: 5, capMinutes: 60 },
    decayMinutes: 60,
  },
  "admin-pin": {
    account: null,
    ip: { threshold: 5, baseMinutes: 5, capMinutes: 60 },
    decayMinutes: 60,
  },
  "otp-send": {
    account: null,
    ip: { threshold: 5, baseMinutes: 60, capMinutes: 60 },
    decayMinutes: 60,
  },
  // Kode via EMAIL (reset pelanggan + verifikasi driver, audit 9):
  // ember terpisah dari otp-send supaya banjir email tidak
  // mengunci OTP WhatsApp (dan sebaliknya); ambang sama 5/jam/IP.
  "email-code-send": {
    account: null,
    ip: { threshold: 5, baseMinutes: 60, capMinutes: 60 },
    decayMinutes: 60,
  },
};

// Menit kunci untuk jumlah kegagalan tertentu (0 = belum dikunci).
export function lockMinutesFor(failCount, policy) {
  if (!policy || failCount < policy.threshold) return 0;
  const minutes = policy.baseMinutes * 2 ** (failCount - policy.threshold);
  return Math.min(minutes, policy.capMinutes);
}

// Identifier login ternormalisasi untuk kunci penghitung akun:
// email -> lowercase; nomor HP -> E.164 (format 08/+62 sama);
// selain itu teks lowercase apa adanya (dipotong).
export function normalizeLoginIdentifier(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.includes("@")) return s.toLowerCase().slice(0, 254);
  return normalizePhone(s) || s.toLowerCase().slice(0, 64);
}

// IP klien untuk kunci penghitung. Utamakan header yang diset
// platform (Vercel: x-vercel-forwarded-for / x-real-ip — tidak bisa
// dipalsukan klien); x-forwarded-for hanya cadangan dan diambil
// entri TERAKHIR (yang ditambahkan proxy terdekat), bukan pertama
// yang bisa diisi klien sendiri.
export function clientIp(request) {
  const vercel = request.headers.get("x-vercel-forwarded-for");
  if (vercel) return vercel.split(",")[0].trim() || null;
  const real = request.headers.get("x-real-ip");
  if (real) return real.trim() || null;
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return null;
}

function keyHash(scope, kind, value) {
  return crypto
    .createHash("sha256")
    .update(`${scope}:${kind}:${value}`)
    .digest("hex");
}

let missingTableLogged = false;
function isMissingTable(err) {
  if (err && err.code === "42P01") {
    if (!missingTableLogged) {
      missingTableLogged = true;
      console.error(
        "[tinulung] tabel tinulung_auth_rate_limits belum ada — " +
          "rate limit login TIDAK aktif sampai migrasi 043 diterapkan",
      );
    }
    return true;
  }
  return false;
}

// Daftar kunci yang berlaku untuk satu percobaan masuk.
function attemptKeys(scope, accountKey, ip) {
  const policy = RATE_LIMIT_POLICIES[scope];
  const keys = [];
  if (policy.account && accountKey) {
    keys.push({ kind: "account", hash: keyHash(scope, "account", accountKey) });
  }
  if (policy.ip) {
    // IP tidak diketahui (mis. lokal): satu ember bersama supaya
    // tetap ada batas, bukan tanpa batas.
    keys.push({ kind: "ip", hash: keyHash(scope, "ip", ip || "unknown") });
  }
  return keys;
}

// Periksa apakah percobaan ini sedang terkunci. Mengembalikan
// { error } (respons 429 siap kirim, pesan generik id/en tanpa
// membocorkan keberadaan akun) atau null bila boleh lanjut.
export async function checkLoginRateLimit({
  scope,
  accountKey = null,
  ip = null,
  lang = "id",
  messageKey = "srv.auth.too_many_login_attempts",
}) {
  const keys = attemptKeys(scope, accountKey, ip);
  if (!keys.length) return null;
  let rows;
  try {
    ({ rows } = await query(
      `SELECT locked_until FROM tinulung_auth_rate_limits
        WHERE scope = $1 AND key_hash = ANY($2) AND locked_until > now()
        ORDER BY locked_until DESC LIMIT 1`,
      [scope, keys.map((k) => k.hash)],
    ));
  } catch (err) {
    if (isMissingTable(err)) return null; // fail-open, lihat header
    throw err;
  }
  if (!rows.length) return null;
  const retrySeconds = Math.max(
    1,
    Math.ceil((new Date(rows[0].locked_until).getTime() - Date.now()) / 1000),
  );
  const minutes = Math.max(1, Math.ceil(retrySeconds / 60));
  const error = fail(
    serverErr(lang, messageKey, { minutes }),
    429,
    "RATE_LIMITED",
  );
  error.headers.set("Retry-After", String(retrySeconds));
  return { error };
}

// Catat satu kegagalan kredensial: naikkan penghitung akun + IP dan
// perbarui locked_until sesuai kebijakan. Kegagalan setelah masa
// luruh (decayMinutes tanpa kegagalan) memulai hitungan dari 1.
// Best-effort terhadap tabel yang belum ada (fail-open); error DB
// lain dilempar supaya tidak diam-diam tanpa perlindungan.
export async function recordLoginFailure({ scope, accountKey = null, ip = null }) {
  const policy = RATE_LIMIT_POLICIES[scope];
  const keys = attemptKeys(scope, accountKey, ip);
  for (const { kind, hash } of keys) {
    const p = policy[kind];
    try {
      // Hitungan baru dihitung di SQL (atomik per baris): luruh bila
      // kegagalan terakhir sudah lewat decayMinutes.
      const { rows } = await query(
        `INSERT INTO tinulung_auth_rate_limits
           (scope, key_hash, fail_count, last_failed_at)
         VALUES ($1, $2, 1, now())
         ON CONFLICT (scope, key_hash) DO UPDATE SET
           fail_count = CASE
             WHEN tinulung_auth_rate_limits.last_failed_at
                    < now() - ($3 || ' minutes')::interval
             THEN 1
             ELSE tinulung_auth_rate_limits.fail_count + 1
           END,
           last_failed_at = now(),
           updated_at = now()
         RETURNING fail_count`,
        [scope, hash, String(policy.decayMinutes)],
      );
      const minutes = lockMinutesFor(rows[0].fail_count, p);
      if (minutes > 0) {
        await query(
          `UPDATE tinulung_auth_rate_limits
              SET locked_until = now() + ($3 || ' minutes')::interval,
                  updated_at = now()
            WHERE scope = $1 AND key_hash = $2`,
          [scope, hash, String(minutes)],
        );
      }
    } catch (err) {
      if (isMissingTable(err)) return;
      throw err;
    }
  }
}

// Masuk berhasil (kredensial terbukti): hapus penghitung AKUN supaya
// pemilik sah tidak dihukum kesalahan ketik sebelumnya. Penghitung
// IP sengaja tidak dihapus (bisa berisi serangan dari IP yang sama)
// dan luruh sendiri setelah decayMinutes.
export async function recordLoginSuccess({ scope, accountKey = null }) {
  const policy = RATE_LIMIT_POLICIES[scope];
  if (!policy.account || !accountKey) return;
  try {
    await query(
      "DELETE FROM tinulung_auth_rate_limits WHERE scope = $1 AND key_hash = $2",
      [scope, keyHash(scope, "account", accountKey)],
    );
  } catch (err) {
    if (isMissingTable(err)) return;
    throw err;
  }
}

// ---------- Batas IP kirim OTP semua purpose (scope 'otp-send') --
// Setiap permintaan kirim (berhasil, gagal provider, maupun nomor
// tidak sah) dihitung SATU terhadap ember IP yang sama; pemeriksaan
// kunci dilakukan SEBELUM kode dibuat/dikirim. Sama seperti login:
// fail-open bila tabel migrasi 043 belum ada.
export async function checkOtpSendRateLimit({ ip = null, lang = "id" } = {}) {
  return checkLoginRateLimit({
    scope: "otp-send",
    ip,
    lang,
    messageKey: "srv.otp.too_many_requests",
  });
}

export async function recordOtpSendAttempt({ ip = null } = {}) {
  return recordLoginFailure({ scope: "otp-send", ip });
}

// Batas IP kirim kode email (scope 'email-code-send', audit 9) —
// pola yang sama: periksa sebelum kode dibuat, catat setiap
// percobaan kirim, hash IP, fail-open bila tabel belum ada.
export async function checkEmailCodeSendRateLimit({ ip = null, lang = "id" } = {}) {
  return checkLoginRateLimit({
    scope: "email-code-send",
    ip,
    lang,
    messageKey: "srv.otp.too_many_requests",
  });
}

export async function recordEmailCodeSendAttempt({ ip = null } = {}) {
  return recordLoginFailure({ scope: "email-code-send", ip });
}
