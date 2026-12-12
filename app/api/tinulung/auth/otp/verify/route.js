// POST /api/tinulung/auth/otp/verify — verifikasi kode OTP + buat sesi.
// Body: { phone, code, name? } (name dipakai bila akun baru dibuat).
// Berhasil -> cookie sesi httpOnly (tinulung_session + tinulung_refresh)
// + { user: { id, role, name, email, phone, driver_id } }.
// Peran: DRIVER bila nomor terdaftar sebagai driver (tinulung_drivers),
// bila tidak CUSTOMER. Kode hanya sekali pakai; maks 5 percobaan.
// Akun MERCHANT TIDAK diterbitkan sesi dari jalur pelanggan ini —
// ditolak 403 dan diarahkan ke portal merchant
// (merchant.tinulung.web.id, POST /auth/merchant-otp). Pemeriksaan
// dilakukan SETELAH kode terbukti benar supaya peran nomor orang
// lain tidak bisa diintip tanpa kode.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../../lib/i18n/server";
import { serverErr } from "../../../../../lib/i18n/server-errors";
import { verifyOtp } from "../../../../../lib/tinulung-otp.js";
import {
  findOrCreateUserByPhone,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { normalizeDeviceSignals, assertDeviceNotBlocked } from "../../../../../lib/tinulung-fake-order.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  try {
    const { phone } = await verifyOtp(body.phone, body.code);
    const existing = await query(
      "SELECT role FROM tinulung_users WHERE phone = $1 ORDER BY created_at ASC, id ASC LIMIT 1",
      [phone],
    );
    if (existing.rows[0]?.role === "MERCHANT") {
      return fail(
        serverErr(lang, "srv.merchant.use_portal"),
        403,
        "MERCHANT_PORTAL_REQUIRED",
      );
    }
    await assertDeviceNotBlocked(request, body);
    const { user, driver } = await findOrCreateUserByPhone(
      phone,
      body.name ? String(body.name).trim().slice(0, 80) : null,
    );
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: user.id,
      role: user.role,
      driverId: driver ? driver.id : null,
      userAgent: meta.userAgent,
      ip: meta.ip,
      ...normalizeDeviceSignals(body),
    });
    const res = ok({
      user: publicUser({ ...user, driver_id: driver ? driver.id : null }),
      message:
        user.role === "DRIVER"
          ? serverErr(lang, "srv.otp.signin_driver")
          : serverErr(lang, "srv.otp.signin_welcome"),
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    if (err.code === "INVALID_BODY")
      return fail(serverErr(lang, "srv.otp.invalid_body"), 400, err.code);
    if (err.code === "NO_ACTIVE_CODE")
      return fail(serverErr(lang, "srv.otp.no_active_code"), 400, err.code);
    if (err.code === "WRONG_CODE")
      return fail(serverErr(lang, "srv.otp.wrong_code"), 401, err.code);
    if (err.code === "RATE_LIMITED")
      return fail(serverErr(lang, "srv.otp.too_many_attempts"), 429, err.code);
    return dbErrorResponse(err, lang);
  }
}
