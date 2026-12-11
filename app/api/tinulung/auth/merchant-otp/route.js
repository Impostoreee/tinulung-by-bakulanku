// POST /api/tinulung/auth/merchant-otp — masuk portal merchant
// dengan OTP WhatsApp. Body: { phone, code } (purpose LOGIN, kode
// diminta lewat POST /api/tinulung/auth/otp/request yang sama).
// HANYA untuk akun MERCHANT yang punya akses outlet (pemilik, atau
// staf MANAGER/STAFF yang diundang pemilik — Batch F; akun staf
// dibuat pemilik tanpa kata sandi, masuknya lewat OTP ini): nomor
// pelanggan/driver atau nomor belum terdaftar TIDAK dibuatkan akun
// di sini — ditolak generik setelah kode terbukti benar
// (kepemilikan nomor terbukti dulu, baru peran diperiksa, supaya
// tidak bisa dipakai mengintip peran nomor orang lain). Berhasil
// -> sesi MERCHANT + { user, merchant } (outlet pertama yang bisa
// diakses, membawa access_role).
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { verifyOtp } from "../../../../lib/tinulung-otp.js";
import {
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../lib/tinulung-auth.js";
import { serializeMerchant } from "../../../../lib/tinulung-merchant.js";
import { getFirstAccessibleMerchant } from "../../../../lib/tinulung-merchant-access.js";
import { query } from "../../../../lib/tinulung-db.js";
import { normalizeDeviceSignals, assertDeviceNotBlocked } from "../../../../lib/tinulung-fake-order.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  try {
    const { phone } = await verifyOtp(body.phone, body.code, "LOGIN");
    const { rows } = await query(
      "SELECT * FROM tinulung_users WHERE phone = $1 LIMIT 1",
      [phone],
    );
    const user = rows[0] ?? null;
    if (!user || user.role !== "MERCHANT") {
      return fail(serverErr(lang, "srv.merchant.signin_failed"), 403, "MERCHANT_NOT_FOUND");
    }
    const merchant = await getFirstAccessibleMerchant(user);
    if (!merchant) {
      return fail(serverErr(lang, "srv.merchant.not_linked"), 403, "MERCHANT_NOT_LINKED");
    }
    if (!user.phone_verified) {
      await query(
        "UPDATE tinulung_users SET phone_verified = true, updated_at = now() WHERE id = $1",
        [user.id],
      ).catch(() => {});
    }
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: user.id,
      role: "MERCHANT",
      userAgent: meta.userAgent,
      ip: meta.ip,
      ...normalizeDeviceSignals(body),
    });
    const res = ok({
      user: publicUser(user),
      merchant: serializeMerchant(merchant, { accessRole: merchant.access_role }),
      message: serverErr(lang, "srv.auth.signin_ok"),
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
