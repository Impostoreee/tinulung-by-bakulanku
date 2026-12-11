// POST /api/tinulung/auth/admin — masuk admin dengan PIN.
// Body: { pin }. PIN diverifikasi sekali terhadap env TINULUNG_ADMIN_PIN
// (timing-safe; PIN TIDAK PERNAH disimpan / dikembalikan), lalu dibuat
// sesi ADMIN cookie httpOnly seperti jalur lain.
// 503 bila env TINULUNG_ADMIN_PIN belum diset (sama seperti dulu).
// Setelah ini, endpoint /api/tinulung/admin/* memakai sesi — header
// `x-admin-pin` per-request TIDAK LAGI diterima.
// Rate limit (audit #6): lockout bertahap per IP (5 gagal -> kunci
// 5,10,20,40, maks 60 menit, pulih sendiri; percobaan selama
// terkunci tidak memperpanjang kunci). Sengaja TANPA penghitung
// global: penyerang dari IP lain tidak bisa mengunci pemilik.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  verifyAdminPin,
  ensureAdminUser,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../lib/tinulung-auth.js";
import {
  checkLoginRateLimit,
  recordLoginFailure,
  clientIp,
} from "../../../../lib/tinulung-auth-rate-limit.js";

export async function POST(request) {
  const lang = await getServerLang();
  if (!process.env.TINULUNG_ADMIN_PIN) {
    return fail(
      serverErr(lang, "srv.auth.admin_not_configured"),
      503,
      "ADMIN_NOT_CONFIGURED",
    );
  }
  const body = await readJson(request);
  const ip = clientIp(request);
  try {
    const limited = await checkLoginRateLimit({ scope: "admin-pin", ip, lang });
    if (limited) return limited.error;
    if (!verifyAdminPin(body.pin)) {
      await recordLoginFailure({ scope: "admin-pin", ip });
      return fail(serverErr(lang, "srv.auth.admin_pin_wrong"), 403, "FORBIDDEN");
    }
    const admin = await ensureAdminUser();
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: admin.id,
      role: "ADMIN",
      driverId: null,
      userAgent: meta.userAgent,
      ip: meta.ip,
    });
    const res = ok({ user: publicUser(admin), message: serverErr(lang, "srv.auth.admin_signin_ok") });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    return dbErrorResponse(err, lang);
  }
}
