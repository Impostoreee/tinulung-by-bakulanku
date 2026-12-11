// POST /api/tinulung/auth/merchant-password — masuk portal merchant
// dengan kata sandi (pola driver-password). Body:
// { identifier, password } — identifier = email ATAU nomor HP.
// Syarat: akun berperan MERCHANT, punya password_hash, nomor HP
// sudah terverifikasi (phone_verified — true sejak pendaftaran
// merchant yang mewajibkan OTP REGISTRATION), dan punya outlet.
// Gagal kredensial selalu generik (anti-enumerasi). Berhasil ->
// sesi MERCHANT + { user, merchant } (outlet pertama).
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
  verifyPassword,
} from "../../../../lib/tinulung-auth.js";
import { findUserByIdentifier } from "../../../../lib/tinulung-password-reset.js";
import {
  serializeMerchant,
  getFirstMerchantForOwner,
} from "../../../../lib/tinulung-merchant.js";

export async function POST(request) {
  const lang = await getServerLang();
  const body = await readJson(request);
  const identifier = String(body.identifier ?? "").trim();
  const password = String(body.password ?? "");
  if (!identifier || !password) {
    return fail(serverErr(lang, "srv.merchant.signin_failed"), 401, "INVALID_CREDENTIALS");
  }
  try {
    const user = await findUserByIdentifier(identifier);
    if (
      !user ||
      user.role !== "MERCHANT" ||
      !user.password_hash ||
      !user.phone_verified ||
      !verifyPassword(password, user.password_hash)
    ) {
      return fail(serverErr(lang, "srv.merchant.signin_failed"), 401, "INVALID_CREDENTIALS");
    }
    const merchant = await getFirstMerchantForOwner(user.id);
    if (!merchant) {
      return fail(serverErr(lang, "srv.merchant.not_linked"), 403, "MERCHANT_NOT_LINKED");
    }
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: user.id,
      role: "MERCHANT",
      userAgent: meta.userAgent,
      ip: meta.ip,
    });
    const res = ok({
      user: publicUser(user),
      merchant: serializeMerchant(merchant),
      message: serverErr(lang, "srv.auth.signin_ok"),
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
