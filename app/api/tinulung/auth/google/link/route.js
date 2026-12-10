// POST /api/tinulung/auth/google/link — tautkan Google ke akun yang
//      sedang masuk (halaman Keamanan Akun). BUKAN login: tidak membuat
//      akun baru, tidak membuat sesi baru, tidak mengubah cookie.
//      Body: { id_token } (credential dari Google Identity Services).
//      Syarat penautan (semua harus dipenuhi):
//        a. Email Google HARUS sama dengan email akun yang sedang masuk
//           (bandingkan lowercase) — bila beda, tolak.
//        b. google_sub itu BELUM tertaut ke akun LAIN (409 bila sudah).
//        c. Bila akun ini SUDAH tertaut ke google_sub yang sama ->
//           idempotent: ok { linked: true, already: true }, tanpa UPDATE.
//      Bila lolos: UPDATE hanya google_sub + email_verified + updated_at
//      pada baris akun sendiri. Nama/email/phone/role TIDAK diubah.
//      JANGAN pakai findOrCreateUserByGoogle di sini — fungsi itu untuk
//      login (membuat akun / menautkan lewat email saat login).
import { ok, fail, readJson, dbErrorResponse } from "../../../../../lib/tinulung-helpers.js";
import { requireCustomer, verifyGoogleIdToken } from "../../../../../lib/tinulung-auth.js";
import { query } from "../../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../../lib/tinulung-gateway.js";

export async function POST(request) {
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  const body = await readJson(request);
  if (!body.id_token) {
    return fail("id_token Google wajib diisi.", 400, "INVALID_BODY");
  }
  try {
    const profile = await verifyGoogleIdToken(body.id_token);
    if (!profile) {
      return fail("Token Google tidak valid atau sudah kedaluwarsa.", 401, "INVALID_GOOGLE_TOKEN");
    }
    // (a) Email Google harus sama dengan email akun yang sedang masuk.
    const accountEmail = String(auth.user.email || "").trim().toLowerCase();
    if (!accountEmail || profile.email !== accountEmail) {
      return fail(
        "Gunakan akun Google dengan email yang sama dengan akun ini.",
        400,
        "GOOGLE_EMAIL_MISMATCH",
      );
    }
    // (b) google_sub sudah tertaut ke akun LAIN?
    const other = await query(
      "SELECT id FROM tinulung_users WHERE google_sub = $1 AND id <> $2 LIMIT 1",
      [profile.sub, auth.user.id],
    );
    if (other.rows.length > 0) {
      return fail(
        "Akun Google ini sudah tertaut ke akun lain.",
        409,
        "GOOGLE_ALREADY_LINKED",
      );
    }
    // (c) Sudah tertaut ke google_sub yang sama -> idempotent, tanpa UPDATE.
    const current = await query(
      "SELECT google_sub FROM tinulung_users WHERE id = $1 LIMIT 1",
      [auth.user.id],
    );
    if (current.rows[0]?.google_sub === profile.sub) {
      return ok({ linked: true, already: true, google_email: profile.email });
    }
    await query(
      `UPDATE tinulung_users
          SET google_sub = $1, email_verified = true, updated_at = now()
        WHERE id = $2`,
      [profile.sub, auth.user.id],
    );
    return ok({ linked: true, google_email: profile.email });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail("Penautan Google belum tersedia.", 503, "GOOGLE_LINK_NOT_AVAILABLE");
    }
    return dbErrorResponse(err);
  }
}
