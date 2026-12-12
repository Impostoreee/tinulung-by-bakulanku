"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  clearSession,
  getBalance,
  getSession,
  syncSessionFromServer,
} from "../lib/dashboard";

// Hook sesi pelanggan — dipisah dari AuthMenu.jsx (performa
// 12 Des 2026) supaya AppShell bisa memakainya tanpa menarik
// komponen header pelanggan ke bundle portal driver.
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

