// POST /api/tinulung/auth/email — masuk / daftar email + kata sandi
// (jalur email yang sudah ada, kini dengan kata sandi yang benar-benar
// diperiksa di server — sebelumnya DashboardAuth hanya mencocokkan
// akun yang tersimpan di localStorage perangkat).
// Body: { mode: 'masuk' | 'daftar', email, password, name? }.
// mode 'daftar': name wajib. Nomor HP TIDAK diterima/disimpan di
// sini (audit #5: belum terbukti milik pendaftar) — pelanggan
// menambahkannya setelah masuk lewat OTP ganti nomor di profil.
// mode 'masuk': akun yang belum punya kata sandi (akun Google/OTP lama)
//   tidak bisa masuk lewat jalur ini — pakai Google / OTP.
// Berhasil -> cookie sesi httpOnly + { user }.
// CATATAN MIGRASI: akun lokal lama (hanya ada di localStorage perangkat,
// belum pernah terdaftar di server) harus daftar ulang di sini —
// kata sandi lama tidak pernah tersimpan di server, jadi tidak ada
// yang bisa diverifikasi.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { clientIp } from "../../../../lib/tinulung-auth-rate-limit.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  loginByEmail,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { normalizeDeviceSignals, assertDeviceNotBlocked } from "../../../../lib/tinulung-fake-order.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  const mode = String(body.mode ?? "masuk").trim().toLowerCase();
  if (!["masuk", "daftar"].includes(mode)) {
    return fail(serverErr(lang, "srv.auth.mode_invalid"), 400, "INVALID_BODY");
  }
  const name = body.name ? String(body.name).trim().slice(0, 80) : null;
  if (mode === "daftar" && !name) {
    return fail(serverErr(lang, "srv.auth.name_required"), 400, "INVALID_BODY");
  }
  try {
    if (mode === "daftar") await assertDeviceNotBlocked(request, body);
    const result = await loginByEmail({
      mode,
      email: body.email,
      password: body.password,
      name,
      lang,
      ip: clientIp(request),
    });
    if (result.error) return result.error;
    const meta = requestMeta(request);
    // Driver yang masuk lewat jalur email: tautkan driver_id supaya
    // sesi tidak rusak (sebelumnya driverId selalu null di jalur ini,
    // sehingga getDriver() gagal). Pelanggan tetap driverId null.
    let driverId = null;
    if (result.user.role === "DRIVER") {
      const byUser = await query(
        "SELECT id FROM tinulung_drivers WHERE user_id = $1 LIMIT 1",
        [result.user.id],
      );
      driverId = byUser.rows[0]?.id ?? null;
      if (!driverId && result.user.phone) {
        const byPhone = await query(
          "SELECT id FROM tinulung_drivers WHERE phone = $1 LIMIT 1",
          [result.user.phone],
        );
        driverId = byPhone.rows[0]?.id ?? null;
      }
    }
    const tokens = await createSession({
      userId: result.user.id,
      role: result.user.role,
      driverId,
      userAgent: meta.userAgent,
      ip: meta.ip,
      ...normalizeDeviceSignals(body),
    });
    const res = ok({
      user: publicUser(result.user),
      message:
        mode === "daftar"
          ? serverErr(lang, "srv.auth.signup_welcome")
          : serverErr(lang, "srv.auth.signin_ok"),
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
