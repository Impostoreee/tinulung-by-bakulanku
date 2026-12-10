// POST /api/tinulung/auth/otp/verify — verifikasi kode OTP + buat sesi.
// Body: { phone, code, name? } (name dipakai bila akun baru dibuat).
// Berhasil -> cookie sesi httpOnly (tinulung_session + tinulung_refresh)
// + { user: { id, role, name, email, phone, driver_id } }.
// Peran: DRIVER bila nomor terdaftar sebagai driver (tinulung_drivers),
// bila tidak CUSTOMER. Kode hanya sekali pakai; maks 5 percobaan.
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { verifyOtp } from "../../../../../lib/tinulung-otp.js";
import {
  findOrCreateUserByPhone,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../../lib/tinulung-auth.js";

export async function POST(request) {
  const body = await readJson(request);
  try {
    const { phone } = await verifyOtp(body.phone, body.code);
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
    });
    const res = ok({
      user: publicUser({ ...user, driver_id: driver ? driver.id : null }),
      message:
        user.role === "DRIVER"
          ? "Masuk sebagai driver."
          : "Masuk berhasil. Selamat datang di Tinulung.",
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    if (err.code === "INVALID_BODY") return fail(err.message, 400, err.code);
    if (err.code === "NO_ACTIVE_CODE") return fail(err.message, 400, err.code);
    if (err.code === "WRONG_CODE") return fail(err.message, 401, err.code);
    if (err.code === "RATE_LIMITED") return fail(err.message, 429, err.code);
    return dbErrorResponse(err);
  }
}
