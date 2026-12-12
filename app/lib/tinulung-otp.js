// Logika OTP login nomor HP Tinulung (pola Kawai0511 bagian D).
//
// Aturan (persis pola Kawai, disesuaikan ke 5 menit seperti Kawai):
//   - Nomor dinormalisasi E.164 (+62) — pakai normalizePhone() yang sama
//     dengan pendaftaran driver.
//   - OTP 6 digit acak (crypto.randomInt), disimpan sebagai HASH SHA-256
//     di tinulung_otp_codes.code_hash — plaintext TIDAK PERNAH disimpan.
//   - Kedaluwarsa 5 menit; maks 5 percobaan per kode (percobaan ke-6
//     menutup kode itu); cooldown kirim ulang 60 detik.
//   - Rate limit: maks 5x minta kode per jam per nomor; maks 10x
//     verifikasi gagal per jam per nomor (dihitung dari SUM(attempts)).
//   - Batas IP kirim (temuan audit 9): SEMUA purpose berbagi ember
//     'otp-send' yang sama dengan pendaftaran — 5 permintaan kirim
//     per jam per IP (hash IP, tabel tinulung_auth_rate_limits),
//     lalu kunci 60 menit. Sebelumnya hanya REGISTRATION yang
//     berbatas IP; LOGIN/PASSWORD_RESET/PHONE_CHANGE/EMAIL_CHANGE
//     bisa diputar banyak nomor dari satu IP untuk membanjiri
//     WhatsApp nomor orang lain. Ambang 5 per keputusan pemilik
//     (12 Des 2026 19:45 WIB), percobaan selama terkunci tidak
//     dicatat jadi kunci tidak diperpanjang serangan, dan pesan
//     429-nya jujur (RATE_LIMITED + Retry-After). Route WAJIB
//     meneruskan ip klien (clientIp); tanpa ip dipakai ember
//     'unknown' bersama — tetap berbatas, bukan tanpa batas.
//   - Respons TIDAK PERNAH berisi kode OTP (hanya expires_in / retry_after).
//   - Kode yang berhasil diverifikasi ditandai verified_at — satu kode
//     hanya bisa dipakai sekali (replay ditolak).
//   - Pengiriman lewat provider interface (tinulung-otp-provider.js).
//     Bila provider gagal (mis. template belum APPROVED), kode tidak
//     pernah aktif — peminta diminta coba lagi nanti (502
//     OTP_SEND_FAILED). Jangan pernah mengirim kode lewat jalur lain
//     (tanpa SMS baru).
//   - ATOMIK (inspeksi #34): kuota/cooldown diperiksa + baris kode
//     di-RESERVASI dalam satu transaksi berkunci advisory per
//     (phone, purpose) SEBELUM provider dipanggil. Reservasi lahir
//     kedaluwarsa (expires_at = now()) dan baru diaktifkan setelah
//     provider sukses — jadi kegagalan provider tetap memakan kuota
//     + cooldown (endpoint tidak bisa dipanggil tanpa batas), dan
//     permintaan bersamaan tidak bisa sama-sama lolos kuota/cooldown.
//     Verifikasi juga satu transaksi berkunci yang sama: hitung gagal
//     per jam, tambah attempts, dan tanda sekali pakai tidak balapan.
import crypto from "crypto";
import { query, withTransaction } from "./tinulung-db.js";
import { normalizePhone } from "./tinulung-helpers.js";
import { sendOtp } from "./tinulung-otp-provider.js";
import {
  checkOtpSendRateLimit,
  recordOtpSendAttempt,
} from "./tinulung-auth-rate-limit.js";

export const OTP_TTL_SECONDS = 5 * 60; // 5 menit
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_REQUESTS_PER_HOUR = 5;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_VERIFY_FAILURES_PER_HOUR = 10;
// Jendela bukti "nomor sudah terverifikasi" sesudah verify berhasil
// (langkah pembuatan akun adalah panggilan terpisah). Saat verify
// berhasil expires_at digeser ke now()+jendela ini, dan
// hasRecentVerifiedOtp MENEGAKKAN expires_at > now() — jadi consume
// (expires_at = now()) benar-benar menghabiskan bukti itu, bukan
// hanya catatan yang diabaikan pemeriksaan berikutnya (perbaikan
// bug T-Merchant 12 Des 2026: sebelumnya kode REGISTRATION yang
// sudah di-consume tetap lolos hasRecentVerifiedOtp selama 10
// menit sejak verified_at).
export const OTP_VERIFIED_WINDOW_MINUTES = 10;
export const OTP_PURPOSES = ["LOGIN", "PASSWORD_RESET", "PHONE_CHANGE", "EMAIL_CHANGE", "REGISTRATION"];

// Purpose membedakan kode login, kode reset kata sandi (migrasi 007),
// kode verifikasi nomor HP baru saat ubah profil (migrasi 015), dan kode
// verifikasi ganti email driver (migrasi 021 — kode dikirim ke nomor HP
// driver yang sekarang), dan kode verifikasi kepemilikan nomor HP saat
// pendaftaran driver (migrasi 023 — REGISTRATION, wajib sebelum akun +
// kata sandi dibuat): kode satu purpose tidak bisa dipakai untuk
// purpose lain. Rate limit / cooldown dihitung PER PURPOSE supaya
// permintaan reset tidak memakan kuota login (dan sebaliknya).

function sha256Hex(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}

function hashEqual(a, b) {
  if (!a || !b) return false;
  const ba = Buffer.from(String(a), "hex");
  const bb = Buffer.from(String(b), "hex");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function otpError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

// Minta kode OTP baru untuk nomor HP. Mengembalikan { phone, expires_in }
// — TIDAK PERNAH mengembalikan kode.
// purpose: 'LOGIN' (default), 'PASSWORD_RESET' (migrasi 007),
// 'PHONE_CHANGE' (migrasi 015 — verifikasi nomor HP baru saat ubah
// profil), 'EMAIL_CHANGE' (migrasi 021 — verifikasi ganti email
// driver, kode dikirim ke nomor HP sekarang), atau 'REGISTRATION'
// (migrasi 023 — verifikasi kepemilikan nomor HP saat pendaftaran
// driver; wajib sebelum akun + kata sandi dibuat).
export async function requestOtp(rawPhone, purpose = "LOGIN", { ip = null } = {}) {
  if (!OTP_PURPOSES.includes(purpose)) {
    throw otpError("Purpose OTP tidak dikenal.", 400, "INVALID_PURPOSE");
  }
  // Batas IP kirim OTP (audit 9) diperiksa + dicatat SEBELUM kode
  // dibuat/dikirim dan sebelum validasi nomor: setiap percobaan
  // (nomor tidak sah, kena cooldown/kuota nomor, gagal provider)
  // memakan satu jatah IP, sama seperti pola pendaftaran
  // sebelumnya, supaya endpoint tidak bisa dipanggil tanpa batas.
  const ipLimited = await checkOtpSendRateLimit({ ip });
  if (ipLimited) {
    const retryAfter = Number(ipLimited.error.headers.get("Retry-After")) || 3600;
    const err = otpError(
      "Terlalu banyak permintaan kode dari jaringan ini. Coba lagi 1 jam lagi.",
      429,
      "RATE_LIMITED",
    );
    err.retryAfter = retryAfter;
    throw err;
  }
  await recordOtpSendAttempt({ ip });
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    throw otpError(
      "Nomor HP tidak valid (contoh: 812xxxx atau +62812xxxx).",
      400,
      "INVALID_PHONE",
    );
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  // Reservasi atomik: kunci advisory per (phone, purpose) menyerialkan
  // permintaan bersamaan; cek kuota 5/jam + cooldown 60 detik dan
  // INSERT reservasi terjadi dalam transaksi yang sama. Reservasi
  // lahir kedaluwarsa supaya kode yang belum terkirim tidak bisa
  // diverifikasi; diaktifkan hanya setelah provider sukses. Baris
  // reservasi tetap terhitung kuota/cooldown walau provider gagal.
  const reserved = await withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `tinulung-otp:${phone}:${purpose}`,
    ]);
    const recent = await client.query(
      `SELECT id, created_at FROM tinulung_otp_codes
        WHERE phone = $1 AND purpose = $2 AND created_at > now() - interval '1 hour'
        ORDER BY created_at DESC`,
      [phone, purpose],
    );
    if (recent.rows.length >= OTP_MAX_REQUESTS_PER_HOUR) {
      return { error: otpError("Terlalu banyak permintaan kode. Coba lagi 1 jam lagi.", 429, "RATE_LIMITED") };
    }
    if (recent.rows.length > 0) {
      const wait =
        OTP_RESEND_COOLDOWN_SECONDS -
        Math.floor((Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000);
      if (wait > 0) {
        const err = otpError(`Tunggu ${wait} detik sebelum minta kode baru.`, 429, "COOLDOWN");
        err.retryAfter = wait;
        return { error: err };
      }
    }
    const { rows } = await client.query(
      `INSERT INTO tinulung_otp_codes (phone, code_hash, purpose, expires_at)
       VALUES ($1, $2, $3, now()) RETURNING id`,
      [phone, sha256Hex(code), purpose],
    );
    return { id: rows[0].id };
  });
  if (reserved.error) throw reserved.error;

  let sent;
  try {
    sent = await sendOtp({ phone, code });
  } catch (err) {
    // Reservasi dibiarkan kedaluwarsa: kuota + cooldown tetap berlaku
    // (inspeksi #34 — provider gagal bukan jalan memanggil tanpa batas).
    if (err.code === "NOT_CONFIGURED") {
      throw otpError(err.message, 503, "OTP_NOT_CONFIGURED");
    }
    throw otpError(
      err.message || "Gagal mengirim kode OTP. Coba lagi sebentar lagi.",
      502,
      "OTP_SEND_FAILED",
    );
  }
  // Aktifkan kode yang baru terkirim (bersyarat: belum terverifikasi).
  await query(
    `UPDATE tinulung_otp_codes
        SET expires_at = now() + interval '${OTP_TTL_SECONDS} seconds'
      WHERE id = $1 AND verified_at IS NULL`,
    [reserved.id],
  );
  return { phone, channel: sent?.channel ?? "whatsapp", expires_in: OTP_TTL_SECONDS };
}

// Verifikasi kode OTP. Berhasil -> kode ditandai verified_at (sekali pakai)
// dan mengembalikan { phone }. Gagal -> attempts +1; kode ditutup bila
// attempts mencapai maks atau sudah kedaluwarsa.
// purpose harus sama dengan saat kode diminta ('LOGIN' /
// 'PASSWORD_RESET' / 'PHONE_CHANGE' / 'EMAIL_CHANGE' / 'REGISTRATION').

// Apakah nomor ini punya kode purpose yang SUDAH terverifikasi dalam
// window menit terakhir DAN belum kedaluwarsa/di-consume? Dipakai
// pendaftaran driver + merchant: POST menolak bila tidak ada kode
// REGISTRATION terverifikasi untuk nomor itu (11 Des 2026 — tutup
// celah daftar pakai nomor orang lain). Bukti terverifikasi berlaku
// selama window sejak verify (expires_at digeser saat verify),
// supaya langkah verifikasi dan langkah pembuatan akun bisa berupa
// dua panggilan terpisah; sesudah consume/kedaluwarsa bukti itu
// mati sungguhan (expires_at > now() ditegakkan di sini).
export async function hasRecentVerifiedOtp(
  rawPhone,
  purpose,
  windowMinutes = OTP_VERIFIED_WINDOW_MINUTES,
) {
  if (!OTP_PURPOSES.includes(purpose)) return false;
  const phone = normalizePhone(rawPhone);
  if (!phone) return false;
  const { rows } = await query(
    `SELECT 1 FROM tinulung_otp_codes
      WHERE phone = $1 AND purpose = $2
        AND verified_at IS NOT NULL
        AND verified_at > now() - ($3 || ' minutes')::interval
        AND expires_at > now()
      LIMIT 1`,
    [phone, purpose, String(windowMinutes)],
  );
  return rows.length > 0;
}

// Habiskan bukti purpose yang sudah terverifikasi untuk nomor ini
// (dipakai setelah pendaftaran berhasil — bukti tidak bisa dipakai
// untuk pendaftaran kedua dengan nomor yang sama). Hanya baris
// yang masih berlaku yang dihabiskan; mengembalikan jumlah baris
// yang benar-benar ter-consume (0 = tidak ada bukti aktif, mis.
// sudah di-consume/kedaluwarsa). `client` opsional = klien
// transaksi pemanggil supaya consume atomik bersama pembuatan akun.
export async function consumeVerifiedOtp(rawPhone, purpose, client = null) {
  if (!OTP_PURPOSES.includes(purpose)) return 0;
  const phone = normalizePhone(rawPhone);
  if (!phone) return 0;
  const run = client ? client.query.bind(client) : query;
  const { rowCount } = await run(
    `UPDATE tinulung_otp_codes SET expires_at = now()
      WHERE phone = $1 AND purpose = $2 AND verified_at IS NOT NULL
        AND expires_at > now()`,
    [phone, purpose],
  );
  return rowCount ?? 0;
}
// Token bukti pendaftaran (audit 2): acak 32 byte base64url, hanya
// HASH-nya yang disimpan (proof_token_hash, migrasi 052). Token
// terikat baris OTP itu sendiri — nomor + purpose REGISTRATION —
// dan hanya berlaku selama jendela bukti terverifikasi (expires_at).
export function isRegistrationProofToken(raw) {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{43}$/.test(raw.trim());
}

export function registrationProofTokenHash(raw) {
  return sha256Hex(String(raw ?? "").trim());
}

// Konsumsi token bukti pendaftaran SECARA ATOMIK di dalam transaksi
// pemanggil (pembuatan driver): satu UPDATE bersyarat — token cocok,
// nomor cocok, purpose REGISTRATION, sudah terverifikasi, belum
// kedaluwarsa, belum pernah dikonsumsi. Mengembalikan true hanya
// untuk pemenang; pemakaian ulang / token nomor lain / kedaluwarsa
// mengembalikan false dan pemanggil WAJIB membatalkan transaksinya.
// Konsumsi juga menghabiskan bukti hasRecentVerifiedOtp baris itu
// (expires_at = now()) supaya jalur merchant tidak memakai sisa bukti
// yang sama untuk pendaftaran kedua.
export async function consumeRegistrationProof(client, { phone: rawPhone, token }) {
  const phone = normalizePhone(rawPhone);
  if (!phone || !isRegistrationProofToken(token)) return false;
  const { rows } = await client.query(
    `UPDATE tinulung_otp_codes
        SET proof_consumed_at = now(), expires_at = now()
      WHERE proof_token_hash = $1
        AND phone = $2
        AND purpose = 'REGISTRATION'
        AND verified_at IS NOT NULL
        AND proof_consumed_at IS NULL
        AND expires_at > now()
      RETURNING id`,
    [registrationProofTokenHash(token), phone],
  );
  return rows.length > 0;
}

export async function verifyOtp(rawPhone, rawCode, purpose = "LOGIN") {
  if (!OTP_PURPOSES.includes(purpose)) {
    throw otpError("Purpose OTP tidak dikenal.", 400, "INVALID_PURPOSE");
  }
  const phone = normalizePhone(rawPhone);
  const code = String(rawCode ?? "").replace(/\D/g, "");
  if (!phone || code.length !== 6) {
    throw otpError("Nomor HP dan kode 6 digit wajib diisi.", 400, "INVALID_BODY");
  }
  // Satu transaksi berkunci advisory yang sama dengan requestOtp:
  // batas 10 gagal/jam, attempts per kode (maks 5), dan tanda sekali
  // pakai diperiksa + ditulis tanpa balapan (inspeksi #34). Hasil
  // dikembalikan sebagai nilai (bukan throw di dalam transaksi)
  // supaya penambahan attempts ikut ter-commit.
  const result = await withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `tinulung-otp:${phone}:${purpose}`,
    ]);
    const failures = await client.query(
      `SELECT COALESCE(SUM(attempts), 0)::int AS total
         FROM tinulung_otp_codes
        WHERE phone = $1 AND purpose = $2 AND created_at > now() - interval '1 hour'`,
      [phone, purpose],
    );
    if (Number(failures.rows[0]?.total ?? 0) >= OTP_MAX_VERIFY_FAILURES_PER_HOUR) {
      return { error: otpError("Terlalu banyak percobaan salah. Minta kode baru 1 jam lagi.", 429, "RATE_LIMITED") };
    }
    const { rows } = await client.query(
      `SELECT * FROM tinulung_otp_codes
        WHERE phone = $1 AND purpose = $2 AND verified_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [phone, purpose],
    );
    const session = rows[0];
    if (!session) {
      return { error: otpError("Belum ada kode aktif. Minta kode baru.", 400, "NO_ACTIVE_CODE") };
    }
    if (session.attempts >= OTP_MAX_ATTEMPTS) {
      await client.query("UPDATE tinulung_otp_codes SET expires_at = now() WHERE id = $1", [session.id]);
      return { error: otpError("Terlalu banyak percobaan salah. Minta kode baru.", 429, "RATE_LIMITED") };
    }
    if (!hashEqual(session.code_hash, sha256Hex(code))) {
      await client.query(
        "UPDATE tinulung_otp_codes SET attempts = attempts + 1 WHERE id = $1",
        [session.id],
      );
      return { error: otpError("Kode salah. Periksa lagi kode yang kamu terima.", 401, "WRONG_CODE") };
    }
    // Sekali pakai bersyarat: hanya baris yang belum terverifikasi.
    // expires_at digeser menjadi akhir jendela bukti terverifikasi
    // (OTP_VERIFIED_WINDOW_MINUTES sejak verify) — kode sendiri
    // tetap tidak bisa diverifikasi ulang (verified_at terisi),
    // dan consume/kedaluwarsa sesudah ini mematikan buktinya.
    // Audit 2: purpose REGISTRATION menerbitkan token bukti sekali
    // pakai dalam UPDATE yang sama — token hanya lahir bila verify
    // benar-benar menang, dan tidak ada jendela token tanpa verified.
    const proofToken =
      purpose === "REGISTRATION" ? crypto.randomBytes(32).toString("base64url") : null;
    const used = await client.query(
      `UPDATE tinulung_otp_codes
          SET verified_at = now(),
              expires_at = now() + ($2 || ' minutes')::interval,
              proof_token_hash = $3,
              proof_consumed_at = NULL
        WHERE id = $1 AND verified_at IS NULL AND expires_at > now()
        RETURNING id`,
      [
        session.id,
        String(OTP_VERIFIED_WINDOW_MINUTES),
        proofToken ? registrationProofTokenHash(proofToken) : null,
      ],
    );
    if (used.rows.length === 0) {
      return { error: otpError("Belum ada kode aktif. Minta kode baru.", 400, "NO_ACTIVE_CODE") };
    }
    return { phone, registrationToken: proofToken };
  });
  if (result.error) throw result.error;
  return { phone: result.phone, registrationToken: result.registrationToken ?? null };
}
