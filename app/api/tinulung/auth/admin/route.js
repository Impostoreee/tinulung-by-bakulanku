// POST /api/tinulung/auth/admin — masuk admin dengan PIN.
// Body: { pin }. PIN diverifikasi sekali terhadap env TINULUNG_ADMIN_PIN
// (timing-safe; PIN TIDAK PERNAH disimpan / dikembalikan), lalu dibuat
// sesi ADMIN cookie httpOnly seperti jalur lain.
// 503 bila env TINULUNG_ADMIN_PIN belum diset (sama seperti dulu).
// Setelah ini, endpoint /api/tinulung/admin/* memakai sesi — header
// `x-admin-pin` per-request TIDAK LAGI diterima.
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import {
  verifyAdminPin,
  ensureAdminUser,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../lib/tinulung-auth.js";

export async function POST(request) {
  if (!process.env.TINULUNG_ADMIN_PIN) {
    return fail(
      "Admin belum dikonfigurasi (env TINULUNG_ADMIN_PIN belum diset).",
      503,
      "ADMIN_NOT_CONFIGURED",
    );
  }
  const body = await readJson(request);
  if (!verifyAdminPin(body.pin)) {
    return fail("PIN admin salah.", 403, "FORBIDDEN");
  }
  try {
    const admin = await ensureAdminUser();
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: admin.id,
      role: "ADMIN",
      driverId: null,
      userAgent: meta.userAgent,
      ip: meta.ip,
    });
    const res = ok({ user: publicUser(admin), message: "Masuk sebagai admin." });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    return dbErrorResponse(err);
  }
}
