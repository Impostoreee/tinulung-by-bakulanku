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
// MEKANISME: middleware (Edge) hanya memeriksa KEBERADAAN cookie
// sesi httpOnly `tinulung_session` (60 menit) ATAU
// `tinulung_refresh` (30 hari) — cookie refresh ikut dihitung
// supaya sesi yang access-nya kedaluwarsa tapi masih bisa
// di-refresh tidak terpental ke /masuk. Validasi sesi yang
// sebenarnya (hash DB, revoked, kedaluwarsa) tetap dilakukan
// per-route API oleh requireAuth di app/lib/tinulung-auth.js —
// middleware ini hanya gerbang UX, bukan pengganti auth.
// /api/* tidak dilewati middleware (matcher di bawah) supaya
// panggilan API klien tetap dijawab 401 oleh route-nya sendiri,
// bukan dialihkan.
//
// TIDAK ADA LOOP: /masuk ada di daftar publik, jadi pengalihan
// tidak pernah mengarah ke rute yang mengalihkan lagi. Pelanggan
// yang sudah masuk (cookie sesi ada) tidak dialihkan saat
// membuka /beranda atau rute lain.
const PUBLIC_EXACT = [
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

function hasSession(request) {
  return (
    request.cookies.has("tinulung_session") ||
    request.cookies.has("tinulung_refresh")
  );
}

export function middleware(request) {
  const { pathname } = request.nextUrl;
  const host = (request.headers.get("host") || "")
    .split(":")[0]
    .toLowerCase();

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
      return NextResponse.rewrite(url);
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
  if (isPublicPath(pathname)) return NextResponse.next();
  if (hasSession(request)) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/masuk";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
