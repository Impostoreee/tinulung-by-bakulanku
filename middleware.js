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
// - /driver/masuk, /driver/daftar — jalur masuk/daftar DRIVER
//   (bukan pelanggan); portal driver sendiri tetap terkunci.
// - /admin — halaman PIN admin; halaman admin lain tetap
//   terkunci untuk tamu.
// Pengecualian driver/admin di atas disengaja: tanpanya, driver
// tidak bisa masuk dan Andrea tidak bisa membuka PIN admin.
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
  "/admin",
  "/driver/masuk",
  "/driver/daftar",
];
const PUBLIC_PREFIX = ["/tanya-jawab"];

export function middleware(request) {
  const { pathname } = request.nextUrl;
  const isPublic =
    PUBLIC_EXACT.includes(pathname) ||
    PUBLIC_PREFIX.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isPublic) return NextResponse.next();
  const hasSession =
    request.cookies.has("tinulung_session") ||
    request.cookies.has("tinulung_refresh");
  if (hasSession) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/masuk";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
