import { NextResponse } from "next/server";

// Situs auth-gated (Andrea, 10 Des 2026): pelanggan dipaksa
// daftar/masuk dulu sebelum melihat fitur apa pun. Tamu yang
// membuka rute apa pun selain daftar di bawah dialihkan ke
// /masuk — layar sambutan gaya onboarding.
//
// RUTE PUBLIK (boleh dibuka tanpa sesi):
// - /masuk, /daftar, /dashboard/masuk, /dashboard/daftar — layar
//   login/daftar itu sendiri.
// - /ketentuan-layanan, /tanya-jawab — ditaut dari layar login
//   (teks persetujuan, ikon "?", "Ada kendala atau lupa nomor?");
//   /tanya-jawab mencakup sub-rutenya (/tanya-jawab/laporan).
// - /driver, /driver/masuk, /driver/daftar — portal driver
//   (landing rekrutmen mitra + jalur masuk/daftar DRIVER, bukan
//   pelanggan); halaman driver lain (dashboard, dokumen) tetap
//   terkunci dan butuh sesi driver.
// - /merchant, /merchant/masuk, /merchant/daftar — portal merchant
//   T-Food (landing rekrutmen warung + jalur masuk/daftar MERCHANT);
//   halaman merchant lain tetap terkunci dan butuh sesi merchant.
// - /admin — halaman PIN admin; halaman admin lain tetap
//   terkunci untuk tamu.
// Pengecualian driver/admin di atas disengaja: tanpanya, driver
// tidak bisa masuk dan Andrea tidak bisa membuka PIN admin.
//
// SUBDOMAIN PORTAL (Andrea, 11 Des 2026): portal driver di
// driver.tinulung.web.id dan portal merchant T-Food di
// merchant.tinulung.web.id — host itu memetakan /X ke rute aplikasi
// /driver/X resp. /merchant/X (mis. /daftar → /driver/daftar).
// Di domain utama, /driver/* dan /merchant/* dialihkan permanen
// (308) ke subdomain masing-masing. Di host preview Vercel, kedua
// awalan itu tetap jalan seperti biasa supaya bisa diuji sebelum
// deploy.
// Cookie sesi httpOnly tanpa atribut Domain (lihat
// app/lib/tinulung-auth.js) bersifat host-only: sesi driver/merchant
// yang dibuat lewat OTP di subdomain berlaku di subdomain itu saja,
// terpisah dari sesi pelanggan di domain utama — memang begitu
// maunya, tiap portal berdiri sendiri di subdomainnya.
//
// MEKANISME: middleware (Edge) memeriksa cookie sesi httpOnly
// `tinulung_session` (60 menit) ATAU `tinulung_refresh` (30 hari)
// dengan FORMAT token yang benar (43 karakter base64url dari 32
// byte acak, inspeksi #36) — cookie asal-asalan tidak membuka
// shell aplikasi. Cookie refresh ikut dihitung supaya sesi yang
// access-nya kedaluwarsa tapi masih bisa di-refresh tidak terpental
// ke /masuk; layar auth mencoba refresh sah sebelum menampilkan
// sambutan (DashboardAuth). Validasi sesi yang sebenarnya (hash
// DB, revoked, kedaluwarsa) tetap dilakukan per-route API oleh
// requireAuth di app/lib/tinulung-auth.js — middleware ini hanya
// gerbang UX, bukan pengganti auth.
//
// CSRF (inspeksi #39): /api/* kini melewati middleware HANYA untuk
// cek Origin (fallback Referer) pada POST/PUT/PATCH/DELETE yang
// membawa cookie sesi — asal harus host yang sama (atau keluarga
// *.tinulung.web.id untuk portal). Tanpa Origin/Referer sama
// sekali (klien non-browser) dibiarkan: browser selalu mengirim
// Origin pada POST lintas situs, dan cookie SameSite=Lax sudah
// menahan kiriman form lintas situs. Webhook/callback gateway,
// cron (secret sendiri), dan callback OAuth dikecualikan — mereka
// tidak memakai cookie sesi. Panggilan API tidak pernah dialihkan;
// penolakan CSRF dijawab 403 JSON.
//
// TIDAK ADA LOOP: /masuk ada di daftar publik, jadi pengalihan
// tidak pernah mengarah ke rute yang mengalihkan lagi. Pelanggan
// yang sudah masuk (cookie sesi ada) tidak dialihkan saat
// membuka /beranda atau rute lain.
const PUBLIC_EXACT = [
  "/",
  "/masuk",
  "/daftar",
  "/dashboard/masuk",
  "/dashboard/daftar",
  "/ketentuan-layanan",
  "/kebijakan-privasi",
  "/admin",
  "/driver",
  "/driver/masuk",
  "/driver/daftar",
  "/merchant",
  "/merchant/masuk",
  "/merchant/daftar",
];
const PUBLIC_PREFIX = ["/tanya-jawab", "/lacak"];

// Subdomain khusus portal: host -> awalan rute aplikasi.
const PORTALS = [
  { host: "driver.tinulung.web.id", prefix: "/driver" },
  { host: "merchant.tinulung.web.id", prefix: "/merchant" },
];
// Host produksi yang /driver + /merchant-nya dialihkan ke subdomain.
const MAIN_HOSTS = [
  "tinulung.web.id",
  "www.tinulung.web.id",
  "tinulung.bakulanku.web.id",
];

function isPublicPath(pathname) {
  return (
    PUBLIC_EXACT.includes(pathname) ||
    PUBLIC_PREFIX.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

// Token sesi = 32 byte acak base64url = tepat 43 karakter
// [A-Za-z0-9_-] (lihat randomToken di app/lib/tinulung-auth.js).
const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function hasSession(request) {
  const access = request.cookies.get("tinulung_session")?.value || "";
  const refresh = request.cookies.get("tinulung_refresh")?.value || "";
  return SESSION_TOKEN_RE.test(access) || SESSION_TOKEN_RE.test(refresh);
}

const CSRF_METHODS = ["POST", "PUT", "PATCH", "DELETE"];
// Jalur tanpa cookie sesi yang punya autentikasi sendiri
// (signature/secret): webhook + callback gateway, cron, callback
// OAuth — jangan pernah ditolak cek Origin.
const CSRF_EXEMPT = /(webhook|callback|\/cron\/|oauth)/i;

function isSameSiteHost(originHost, host) {
  if (!originHost || !host) return false;
  if (originHost === host) return true;
  const family = (h) => h === "tinulung.web.id" || h.endsWith(".tinulung.web.id");
  return family(originHost) && family(host);
}

// null = lolos; Response 403 = ditolak.
function csrfRejection(request, pathname, host) {
  if (!CSRF_METHODS.includes(request.method)) return null;
  if (CSRF_EXEMPT.test(pathname)) return null;
  // Hanya permintaan terautentikasi (cookie sesi berformat benar)
  // yang bisa disalahgunakan CSRF; login/daftar tamu tidak.
  if (!hasSession(request)) return null;
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  let sourceHost = null;
  try {
    if (origin) sourceHost = new URL(origin).host.split(":")[0].toLowerCase();
    else if (referer) sourceHost = new URL(referer).host.split(":")[0].toLowerCase();
  } catch {
    sourceHost = "invalid";
  }
  if (!sourceHost) return null; // klien non-browser tanpa Origin/Referer
  if (isSameSiteHost(sourceHost, host)) return null;
  const en = (request.cookies.get("tinulung-lang")?.value || "") === "en";
  return NextResponse.json(
    {
      ok: false,
      error: en
        ? "Request rejected because it came from another site. Reload the Tinulung page and try again."
        : "Permintaan ditolak karena berasal dari situs lain. Muat ulang halaman Tinulung lalu coba lagi.",
      code: "CSRF_FORBIDDEN",
    },
    { status: 403 },
  );
}

// Teruskan pathname ke root layout (header permintaan) supaya
// layout bisa memilih manifest PWA per portal: customer monokrom,
// driver/merchant/admin biru (Andrea 18 Des 2026). Tanpa ini
// layout hanya tahu host, dan /admin di domain utama akan ikut
// manifest customer.
function withPathname(request, pathname, init) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-tinulung-pathname", pathname);
  return NextResponse.next({
    ...init,
    request: { headers: requestHeaders },
  });
}

export function middleware(request) {
  const { pathname } = request.nextUrl;
  const host = (request.headers.get("host") || "")
    .split(":")[0]
    .toLowerCase();

  // --- Domain Vercel dialihkan permanen ke domain utama ---
  // (Andrea, 19 Des 2026: hapus/alihkan tinulung domain vercel.)
  // Hanya dua host produksi Vercel; URL preview per-deployment
  // tetap jalan untuk pengujian.
  if (host === "tinulung.vercel.app" || host === "tinulung-impostoreee.vercel.app") {
    const url = request.nextUrl.clone();
    url.protocol = "https:";
    url.host = "tinulung.web.id";
    url.port = "";
    return NextResponse.redirect(url, 308);
  }

  // --- API: hanya cek CSRF, tidak pernah dialihkan/dipetakan ---
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return csrfRejection(request, pathname, host) || NextResponse.next();
  }

  // --- Portal driver/merchant di subdomain sendiri ---
  const portal = PORTALS.find((p) => p.host === host);
  if (portal) {
    const { prefix } = portal;
    // Bentuk lama /driver/... (resp. /merchant/...) di subdomain
    // diarahkan ke bentuk baru /... supaya tidak ada dua alamat
    // untuk halaman yang sama.
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      const url = request.nextUrl.clone();
      url.pathname =
        pathname === prefix ? "/" : pathname.slice(prefix.length);
      return NextResponse.redirect(url, 308);
    }
    // Petakan /X di subdomain ke rute aplikasi <prefix>/X.
    const mapped = pathname === "/" ? prefix : `${prefix}${pathname}`;
    if (isPublicPath(mapped) || hasSession(request)) {
      const url = request.nextUrl.clone();
      url.pathname = mapped;
      const requestHeaders = new Headers(request.headers);
      requestHeaders.set("x-tinulung-pathname", mapped);
      return NextResponse.rewrite(url, {
        request: { headers: requestHeaders },
      });
    }
    const login = request.nextUrl.clone();
    login.pathname = "/masuk";
    login.search = "";
    return NextResponse.redirect(login);
  }

  // --- Domain utama: /driver/* + /merchant/* pindah permanen ---
  if (MAIN_HOSTS.includes(host)) {
    const target = PORTALS.find(
      (p) => pathname === p.prefix || pathname.startsWith(`${p.prefix}/`),
    );
    if (target) {
      const rest =
        pathname === target.prefix
          ? "/"
          : pathname.slice(target.prefix.length);
      return NextResponse.redirect(
        new URL(`https://${target.host}${rest}${request.nextUrl.search}`),
        308,
      );
    }
  }

  // --- Gerbang auth domain utama / preview (perilaku lama) ---
  // HTML /t-bike + /beranda wajib direvalidasi Safari sesudah
  // deploy (bundle lama ter-cache = "tidak ada perubahan",
  // Andrea 12 Des 2026 15:31 WIB). Aset hashed tetap immutable.
  const noCache = pathname === "/t-bike" || pathname === "/beranda";
  const withNoCache = (res) => {
    if (noCache) res.headers.set("Cache-Control", "no-cache, must-revalidate");
    return res;
  };
  if (isPublicPath(pathname))
    return withNoCache(withPathname(request, pathname));
  if (hasSession(request))
    return withNoCache(withPathname(request, pathname));
  const url = request.nextUrl.clone();
  url.pathname = "/masuk";
  url.search = "";
  return withNoCache(NextResponse.redirect(url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
