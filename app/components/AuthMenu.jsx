"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearSession, getAccount, getBalance, getSession } from "../lib/dashboard";
import { rupiah } from "../lib/fares";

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

function initialOf(name) {
  const n = (name || "").trim();
  return n ? n.charAt(0).toUpperCase() : "?";
}

function useLogout() {
  const router = useRouter();
  return () => {
    // Cabut sesi server juga (cookie httpOnly) — bukan hanya cache lokal.
    fetch("/api/tinulung/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    clearSession();
    router.push("/beranda");
  };
}

// Header topbar: belum masuk → tombol Masuk + Daftar; sudah masuk → nama
// pelanggan + saldo singkat + tombol Keluar (tombol Masuk/Daftar disembunyikan).
export default function AuthMenu() {
  const { session, balance, ready } = useTinulungSession();
  const logout = useLogout();
  if (!ready || !session) {
    return (
      <>
        <Link className="btn btn-ghost" href="/masuk">Masuk</Link>
        <Link className="btn" href="/daftar">Daftar</Link>
      </>
    );
  }
  const name = getAccount()?.name || session.name || session.email;
  return (
    <span className="auth-user">
      <Link className="auth-user-link" href="/dashboard/profil" aria-label="Profil saya">
        <span className="auth-avatar" aria-hidden="true">{initialOf(name)}</span>
        <span className="auth-name">{name}</span>
        <span className="auth-balance">{rupiah(balance)}</span>
      </Link>
      <button className="btn btn-ghost auth-logout" onClick={logout}>Keluar</button>
    </span>
  );
}

// Tautan Masuk/Daftar di sidebar desktop dan drawer mobile: belum masuk →
// tautan Masuk + Daftar; sudah masuk → tautan Dashboard/Profil + Keluar.
export function AuthMenuLinks({ onNavigate }) {
  const pathname = usePathname();
  const { session, ready } = useTinulungSession();
  const logout = useLogout();
  if (!ready || !session) {
    return (
      <>
        <Link href="/masuk" onClick={onNavigate} className={pathname === "/masuk" ? "active" : ""}><span>◉</span> Masuk</Link>
        <Link href="/daftar" onClick={onNavigate} className={pathname === "/daftar" ? "active" : ""}><span>✚</span> Daftar</Link>
      </>
    );
  }
  const name = getAccount()?.name || session.name || session.email;
  return (
    <>
      <Link href="/dashboard" onClick={onNavigate} className={pathname === "/dashboard" ? "active" : ""}><span>◉</span> {name}</Link>
      <Link href="/dashboard/profil" onClick={onNavigate} className={pathname === "/dashboard/profil" ? "active" : ""}><span>✚</span> Profil</Link>
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault();
          if (onNavigate) onNavigate();
          logout();
        }}
      >
        <span>↩</span> Keluar
      </a>
    </>
  );
}
