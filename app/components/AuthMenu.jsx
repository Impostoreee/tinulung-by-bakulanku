"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { getAccount } from "../lib/dashboard";
import { rupiah } from "../lib/services-public";
import { useLanguage } from "./LanguageProvider";
import { useTinulungSession } from "./useTinulungSession";

export { useTinulungSession, useLogout } from "./useTinulungSession";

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
        <Image src="/dompet-bakulanku-tinulung.png" alt="" width={24} height={24} className="header-wallet-logo" style={{ filter: "grayscale(1)" }} />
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
