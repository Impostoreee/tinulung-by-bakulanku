"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearSession, getAccount, getBalance, getSession } from "../lib/dashboard";
import { rupiah } from "../lib/fares";
import { useLanguage } from "./LanguageProvider";

// Status login bersama untuk semua menu: header topbar, sidebar desktop,
// drawer mobile, dan menu bawah HP. Sesi disimpan di localStorage
// ("tinulung-session") saat login/daftar berhasil; sebelum mount, tampilkan
// tombol Masuk/Daftar (seperti saat belum masuk) supaya tidak ada kedipan
// dan tidak ada perbedaan render server/client.
export function useTinulungSession() {
  const pathname = usePathname();
  const [session, setSessionState] = useState(null);
  const [balance, setBalanceState] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    function read() {
      const s = getSession();
      setSessionState(s);
      setBalanceState(s ? getBalance() : 0);
      setReady(true);
    }
    read();
    window.addEventListener("storage", read);
    window.addEventListener("tinulung-session-changed", read);
    return () => {
      window.removeEventListener("storage", read);
      window.removeEventListener("tinulung-session-changed", read);
    };
  }, [pathname]);

  return { session, balance, ready };
}

// Dipakai juga oleh satu-satunya tombol Keluar di "Kelola akun"
// halaman Profil — supaya semua jalan keluar memakai logika yang sama.
export function useLogout() {
  const router = useRouter();
  return () => {
    // Cabut sesi server juga (cookie httpOnly) — bukan hanya cache lokal.
    fetch("/api/tinulung/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    clearSession();
    router.push("/beranda");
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
