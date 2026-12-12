// POST /api/tinulung/auth/driver-password — masuk driver dengan kata
// sandi (11 Des 2026, pilihan TAMBAHAN — OTP WhatsApp tetap ada).
// Body: { identifier, password } — identifier = email ATAU nomor HP.
// Kata sandi disimpan sebagai hash scrypt di tinulung_users
// (password_hash — TIDAK ada kolom kata sandi di tinulung_drivers).
// Syarat: akun berperan DRIVER, punya password_hash, dan nomor HP sudah
// terverifikasi (phone_verified = true — sejak pendaftaran driver
// mewajibkan OTP, flag ini langsung true saat daftar; akun lama yang
// belum terverifikasi tetap harus login OTP dulu). Identifier email
// diresolusi lewat tinulung_users.email DAN tinulung_drivers.email
// (email pendaftaran yang tidak tersalin ke akun login karena sudah
// dipakai akun pelanggan lama — lihat tinulung-driver-login.js),
// jadi kata sandi pendaftaran bisa dipakai masuk dengan email
// maupun nomor HP. Sesi yang diterbitkan SAMA dengan sesi login OTP
// (cookie httpOnly + driver_id). Gagal login selalu menjawab generik
// INVALID_CREDENTIALS (anti-enumerasi), kecuali akun yang ditemukan
// ternyata bukan driver (403 DRIVER_NOT_LINKED).
// Rate limit per akun + IP sama dengan login kata sandi pelanggan
// (audit #6, scope 'password' bersama) + batas kata sandi 128.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
  verifyPasswordOrDummy,
} from "../../../../lib/tinulung-auth.js";
import {
  checkLoginRateLimit,
  recordLoginFailure,
  recordLoginSuccess,
  normalizeLoginIdentifier,
  clientIp,
} from "../../../../lib/tinulung-auth-rate-limit.js";
import { resolveDriverPasswordLogin } from "../../../../lib/tinulung-driver-login.js";
import { query } from "../../../../lib/tinulung-db.js";
import { normalizeDeviceSignals, assertDeviceNotBlocked } from "../../../../lib/tinulung-fake-order.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  const identifier = String(body.identifier ?? "").trim();
  const password = String(body.password ?? "");
  if (!identifier || !password) {
    return fail(serverErr(lang, "srv.auth.invalid_credentials"), 401, "INVALID_CREDENTIALS");
  }
  const accountKey = normalizeLoginIdentifier(identifier);
  const ip = clientIp(request);
  try {
    const limited = await checkLoginRateLimit({
      scope: "password",
      accountKey,
      ip,
      lang,
    });
    if (limited) return limited.error;
    // Resolusi identitas + verifikasi kata sandi (email lewat
    // users.email maupun drivers.email; HP lewat users.phone).
    // Jawaban generik untuk semua kegagalan kredensial (anti-enumerasi):
    // akun tidak ada, bukan driver, belum punya kata sandi, nomor belum
    // terverifikasi, atau kata sandi salah — semuanya 401 yang sama.
    // verifyPasswordOrDummy menyamakan waktu respons (scrypt tetap
    // jalan walau akun tidak ada / belum punya kata sandi; batas
    // 128 karakter ditegakkan di dalam verifyPassword).
    const resolved = await resolveDriverPasswordLogin(identifier, password, {
      verify: verifyPasswordOrDummy,
    });
    if (!resolved) {
      await recordLoginFailure({ scope: "password", accountKey, ip });
      return fail(serverErr(lang, "srv.auth.invalid_credentials"), 401, "INVALID_CREDENTIALS");
    }
    const { user } = resolved;
    await recordLoginSuccess({ scope: "password", accountKey });
    // Resolusi lewat drivers.email sudah tahu baris drivernya;
    // jalur lain cari seperti sebelumnya (user_id, lalu nomor HP).
    let driver = resolved.driverId ? { id: resolved.driverId } : null;
    if (!driver && user.id) {
      const byUser = await query(
        "SELECT * FROM tinulung_drivers WHERE user_id = $1 ORDER BY created_at ASC, id ASC LIMIT 1",
        [user.id],
      );
      driver = byUser.rows[0] ?? null;
    }
    if (!driver && user.phone) {
      const byPhone = await query(
        "SELECT * FROM tinulung_drivers WHERE phone = $1 ORDER BY created_at ASC, id ASC LIMIT 1",
        [user.phone],
      );
      driver = byPhone.rows[0] ?? null;
    }
    if (!driver) {
      return fail(serverErr(lang, "srv.auth.driver_not_linked"), 403, "DRIVER_NOT_LINKED");
    }
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: user.id,
      role: "DRIVER",
      driverId: driver.id,
      userAgent: meta.userAgent,
      ip: meta.ip,
      ...normalizeDeviceSignals(body),
    });
    const res = ok({
      user: publicUser({ ...user, driver_id: driver.id }),
      message: serverErr(lang, "srv.auth.signin_ok"),
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
