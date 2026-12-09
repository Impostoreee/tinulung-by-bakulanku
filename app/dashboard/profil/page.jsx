"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSession, getAccount, writeJSON } from "../../lib/dashboard";

// Tab Profil dashboard: nama, email, HP, penjelasan satu akun/satu saldo,
// dan tombol keluar.
export default function DashboardProfil() {
  const router = useRouter();
  const [account, setAccount] = useState(null);
  const [session, setSession] = useState(null);

  useEffect(() => {
    const s = getSession();
    if (!s) { router.replace("/dashboard/masuk"); return; }
    setSession(s);
    setAccount(getAccount());
  }, [router]);

  function logout() {
    try { localStorage.removeItem("tinulung-session"); } catch {}
    router.push("/dashboard/masuk");
  }

  if (!session) return <p>Memuat profil…</p>;

  return (
    <>
      <h1>Profil</h1>
      <p className="lead">Akun pelanggan Tinulung kamu.</p>
      <div className="card">
        <p><strong>Nama:</strong> {account?.name || session.name}</p>
        <p><strong>Email:</strong> {session.email}</p>
        <p><strong>No. HP:</strong> {account?.hp || "—"}</p>
        <p><strong>Masuk lewat:</strong> {session.via === "google" ? "Google" : "Email"}</p>
        <p style={{ fontSize: "0.9rem", color: "#5b6b8c" }}>
          Satu akun, satu nama Google, satu dompet — akun Bakulanku = akun Tinulung.
        </p>
        <button className="btn btn-ghost" onClick={logout}>Keluar</button>
      </div>
    </>
  );
}
