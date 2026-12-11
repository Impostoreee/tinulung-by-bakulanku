"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  clearSession,
  getAccount,
  getBalance,
  getSession,
  syncSessionFromServer,
} from "../lib/dashboard";
import { rupiah } from "../lib/fares";
import { useLanguage } from "./LanguageProvider";

// Status login bersama untuk semua menu: header topbar, sidebar desktop,
// drawer mobile, dan menu bawah HP. Cache tampilan localStorage
// ("tinulung-session") hanya untuk render awal; kebenaran sesi selalu
// dari server — hook ini menyinkronkan cache lewat
// syncSessionFromServer() (cookie sah + cache hilang = tetap masuk,
// access kedaluwarsa dicoba refresh, tamu sungguhan = cache akun
// dibersihkan; inspeksi #36/#40). Sebelum mount, tampilkan tombol
// Masuk/Daftar supaya tidak ada kedipan dan tidak ada perbedaan
// render server/client.
//
// Rute publik/portal tidak diarahkan ke /masuk saat tamu; rute
// pelanggan terlindungi yang sesinya ternyata tidak sah diarahkan
// masuk dengan jujur (bukan tampil kosong).
const GUEST_OK_PREFIXES = [
  "/",
  "/masuk",
  "/daftar",
  "/dashboard/masuk",
  "/dashboard/daftar",
  "/ketentuan-layanan",
  "/kebijakan-privasi",
  "/tanya-jawab",
  "/lacak",
  "/driver",
  "/merchant",
  "/admin",
];

export function useTinulungSession() {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSessionState] = useState(null);
  const [balance, setBalanceState] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    function read() {
      const s = getSession();
      setSessionState(s);
      setBalanceState(s ? getBalance() : 0);
      setReady(true);
    }
    read();
    window.addEventListener("storage", read);
    window.addEventListener("tinulung-session-changed", read);
    // Sinkronkan dengan sesi server (berbagi satu permintaan untuk
    // semua pemakai hook yang mount bersamaan).
    syncSessionFromServer().then((result) => {
      if (cancelled) return;
      read();
      if (result.status !== "guest") return;
      const guestOk = GUEST_OK_PREFIXES.some(
        (prefix) => pathname === prefix || pathname?.startsWith(`${prefix}/`),
      );
      if (!guestOk) router.replace("/masuk");
    });
    return () => {
      cancelled = true;
      window.removeEventListener("storage", read);
      window.removeEventListener("tinulung-session-changed", read);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return { session, balance, ready };
}

// Dipakai juga oleh satu-satunya tombol Keluar di "Kelola akun"
// halaman Profil — supaya semua jalan keluar memakai logika yang sama.
export function useLogout() {
  const router = useRouter();
  // Menunggu pencabutan sesi server selesai (inspeksi #36) sebelum
  // membersihkan cache akun + pindah ke /masuk — refresh token tidak
  // boleh tertinggal hidup karena halaman keburu berpindah.
  return async () => {
    try {
      await fetch("/api/tinulung/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      /* jaringan gagal: cache lokal tetap dibersihkan di bawah */
    }
    clearSession();
    router.push("/masuk");
  };
}

// Header topbar: belum masuk → tombol Masuk + Daftar; sudah masuk → nama
// pelanggan + chip saldo berlogo dompet (ke /dashboard/dompet). Avatar
// profil TIDAK ada di header lagi (Andrea, 10 Des 2026) — hanya nama
// pelanggan + chip saldo. Tombol Keluar TIDAK ada di header lagi
// (Andrea, 10 Des 2026): satu-satunya tombol Keluar ada di "Kelola akun"
// halaman Profil.
export default function AuthMenu() {
  const { t } = useLanguage();
  const pathname = usePathname();
  const { session, balance, ready } = useTinulungSession();
  if (!ready || !session) {
    // Di halaman masuk/daftar, tombol yang sama dengan halaman ini
    // disembunyikan; yang tampil hanya tautan silang ke halaman satunya.
    if (pathname === "/masuk" || pathname === "/dashboard/masuk") {
      return <Link className="btn" href="/daftar">{t("dash.common.signUp")}</Link>;
    }
    if (pathname === "/daftar" || pathname === "/dashboard/daftar") {
      return <Link className="btn btn-ghost" href="/masuk">{t("dash.common.signIn")}</Link>;
    }
    return (
      <>
        <Link className="btn btn-ghost" href="/masuk">{t("dash.common.signIn")}</Link>
        <Link className="btn" href="/daftar">{t("dash.common.signUp")}</Link>
      </>
    );
  }
  const name = getAccount()?.name || session.name || session.email;
  return (
    <span className="auth-user">
      <Link className="auth-user-link" href="/dashboard/profil" aria-label={t("dash.common.myProfile")}>
        <span className="auth-name">{name}</span>
      </Link>
      <Link className="header-wallet" href="/dashboard/dompet" aria-label={t("dash.auth.openWallet").replace("{balance}", rupiah(balance))}>
        <Image src="/dompet-bakulanku-tinulung.png" alt="" width={24} height={24} className="header-wallet-logo" />
        <span className="header-wallet-balance">{rupiah(balance)}</span>
      </Link>
    </span>
  );
}

// Tautan akun di sidebar desktop dan drawer mobile: belum masuk → tidak
// menampilkan apa pun (Masuk/Daftar hanya ada di header); sudah masuk →
// tautan Dashboard/Profil. Tautan Keluar TIDAK ada di sini lagi
// (Andrea, 10 Des 2026): satu-satunya tombol Keluar ada di "Kelola akun"
// halaman Profil.
export function AuthMenuLinks({ onNavigate }) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const { session, ready } = useTinulungSession();
  if (!ready || !session) {
    return null;
  }
  const name = getAccount()?.name || session.name || session.email;
  return (
    <>
      <Link href="/dashboard" onClick={onNavigate} className={pathname === "/dashboard" ? "active" : ""}><span>◉</span> {name}</Link>
      <Link href="/dashboard/profil" onClick={onNavigate} className={pathname === "/dashboard/profil" ? "active" : ""}><span>✚</span> {t("dash.nav.profile")}</Link>
    </>
  );
}
