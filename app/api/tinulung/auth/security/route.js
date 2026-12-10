// GET /api/tinulung/auth/security — fakta keamanan akun pelanggan sendiri
//      (halaman Keamanan Akun).
//      Mengembalikan boolean has_password / google_linked (bukan nilai
//      hash/sub-nya sendiri) + status verifikasi phone/email. Email boleh
//      tampil karena sudah tampil di Profil. DB/tabel belum ada ->
//      dbErrorResponse (pesan ramah, tanpa nama tabel/env).
import { ok, fail, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import { requireCustomer } from "../../../../lib/tinulung-auth.js";
import { query } from "../../../../lib/tinulung-db.js";
import { isMissingTableError } from "../../../../lib/tinulung-gateway.js";

export async function GET(request) {
  const lang = await getServerLang();
  const auth = await requireCustomer(request);
  if (auth.error) return auth.error;
  try {
    const { rows } = await query(
      `SELECT password_hash IS NOT NULL AS has_password,
              google_sub IS NOT NULL AS google_linked,
              phone, phone_verified, email_verified, email
         FROM tinulung_users
        WHERE id = $1
        LIMIT 1`,
      [auth.user.id],
    );
    const row = rows[0];
    if (!row) {
      return fail(serverErr(lang, "srv.auth.account_not_found"), 404, "USER_NOT_FOUND");
    }
    return ok({
      has_password: Boolean(row.has_password),
      google_linked: Boolean(row.google_linked),
      phone: row.phone ?? null,
      phone_verified: Boolean(row.phone_verified),
      email: row.email ?? null,
      email_verified: Boolean(row.email_verified),
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail(serverErr(lang, "srv.auth.security_unavailable"), 503, "SECURITY_NOT_AVAILABLE");
    }
    return dbErrorResponse(err, lang);
  }
}
