// POST /api/tinulung/auth/google — login Google (jalur yang sudah ada,
// kini diverifikasi di server, bukan decode di klien).
// Body: { id_token } (credential dari Google Identity Services).
// Server memverifikasi id_token ke Google (aud = Client ID Tinulung,
// iss, exp), lalu cari/buat user dari google_sub dan membuat sesi
// cookie httpOnly. TIDAK PERNAH percaya payload JWT yang di-decode
// klien tanpa verifikasi.
// Akun Google yang emailnya sama dengan akun yang sudah ada hanya
// ditautkan bila aman (audit #5): email Google wajib terverifikasi;
// akun lama belum terverifikasi dinetralkan kredensialnya, dan akun
// dengan nomor HP terverifikasi tidak digabung otomatis (409 —
// masuk lewat OTP/kata sandi lalu tautkan di Keamanan Akun).
import { ok, fail, readJson, dbErrorResponse } from "../../../../lib/tinulung-helpers.js";
import { getServerLang } from "../../../../lib/i18n/server";
import { serverErr } from "../../../../lib/i18n/server-errors";
import {
  verifyGoogleIdToken,
  findOrCreateUserByGoogle,
  createSession,
  attachSessionCookies,
  publicUser,
  requestMeta,
} from "../../../../lib/tinulung-auth.js";
import { normalizeDeviceSignals, assertDeviceNotBlocked } from "../../../../lib/tinulung-fake-order.js";

export async function POST(request) {
  const lang = await getServerLang();
  // Mode redirect GIS (browser dalam aplikasi: popup pilihan akun
  // Google berputar terus dan credential tidak pernah kembali):
  // Google POST form credential + g_csrf_token ke sini, sesi
  // diterbitkan lalu redirect 303 ke /beranda.
  const contentType = request.headers.get("content-type") || "";
  const isForm = contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data");
  let body = {};
  if (isForm) {
    const form = await request.formData().catch(() => null);
    const csrfBody = form?.get("g_csrf_token");
    const csrfCookie = (request.headers.get("cookie") || "")
      .split(";").map((s) => s.trim()).find((s) => s.startsWith("g_csrf_token="))?.slice("g_csrf_token=".length);
    if (csrfCookie && csrfBody && decodeURIComponent(csrfCookie) !== String(csrfBody)) {
      return Response.redirect(new URL("/masuk?google=failed&reason=csrf", request.url), 303);
    }
    body = { id_token: form?.get("credential") || "" };
  } else {
    body = await readJson(request);
  }
  if (!body.id_token) {
    if (isForm) return Response.redirect(new URL("/masuk?google=failed&reason=empty", request.url), 303);
    return fail(serverErr(lang, "srv.auth.google_token_required"), 400, "INVALID_BODY");
  }
  try {
    const profile = await verifyGoogleIdToken(body.id_token);
    if (!profile) {
      if (isForm) return Response.redirect(new URL("/masuk?google=failed&reason=token", request.url), 303);
      return fail(serverErr(lang, "srv.auth.google_token_invalid"), 401, "INVALID_GOOGLE_TOKEN");
    }
    await assertDeviceNotBlocked(request, body);
    const user = await findOrCreateUserByGoogle(profile);
    if (!user) {
      if (isForm) return Response.redirect(new URL("/masuk?google=failed&reason=user", request.url), 303);
      // Bukan 500 (inspeksi #37): penautan tidak menghasilkan akun
      // pelanggan — jawab 409 yang bisa ditindaklanjuti pengguna.
      return fail(serverErr(lang, "srv.auth.google_link_failed"), 409, "GOOGLE_LINK_FAILED");
    }
    const meta = requestMeta(request);
    const tokens = await createSession({
      userId: user.id,
      role: user.role,
      driverId: null,
      userAgent: meta.userAgent,
      ip: meta.ip,
      ...normalizeDeviceSignals(body),
    });
    if (isForm) {
      // Response.redirect() header-nya immutable: menempel cookie
      // sesi padanya melempar TypeError "immutable" (penyebab
      // terpental ke /masuk?google=failed, log live 19 Des 2026).
      // Bangun respons 303 sendiri supaya cookie bisa ditempel.
      const res = new Response(null, {
        status: 303,
        headers: { Location: new URL("/beranda", request.url).toString() },
      });
      return attachSessionCookies(res, tokens);
    }
    const res = ok({
      user: publicUser(user),
      message: serverErr(lang, "srv.auth.google_signin_ok"),
    });
    return attachSessionCookies(res, tokens);
  } catch (err) {
    console.error("[tinulung] google redirect login gagal:", err?.code || err?.message || err);
    if (isForm) return Response.redirect(new URL(`/masuk?google=failed&reason=${encodeURIComponent(String(err?.code || "server").toLowerCase())}`, request.url), 303);
    // Akun driver/merchant (inspeksi #37): arahkan ke portal
    // masing-masing dengan pesan + portal_url, tanpa menerbitkan
    // sesi pelanggan dan tanpa membuka data akun.
    if (err && (err.code === "DRIVER_PORTAL_REQUIRED" || err.code === "MERCHANT_PORTAL_REQUIRED")) {
      const key =
        err.code === "DRIVER_PORTAL_REQUIRED"
          ? "srv.driver.use_portal"
          : "srv.merchant.use_portal";
      return Response.json(
        {
          ok: false,
          error: serverErr(lang, key),
          code: err.code,
          portal_url: err.portalUrl ?? null,
        },
        { status: 403 },
      );
    }
    if (err && err.code === "GOOGLE_LINK_CONFLICT") {
      return fail(
        serverErr(lang, "srv.auth.google_link_conflict"),
        409,
        "GOOGLE_LINK_CONFLICT",
      );
    }
    return dbErrorResponse(err, lang);
  }
}
