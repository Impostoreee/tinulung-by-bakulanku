"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  GOOGLE_CLIENT_ID,
  decodeGoogleJwt,
  getAccount,
  setSession,
  writeJSON,
} from "../lib/dashboard";

// Form Masuk / Daftar dashboard pelanggan, dipakai di /dashboard/masuk,
// /dashboard/daftar, dan di /masuk & /daftar di website Tinulung (tanpa
// redirect — form tampil langsung di domain yang dibuka). Login Google
// memakai Google Identity Services dengan Client ID "Tinulung Dashboard
// Web". Consent screen masih Testing, jadi Google membatasi login ke test
// user terdaftar.
export default function DashboardAuth({ mode, authBase = "/dashboard" }) {
  const isLogin = mode === "masuk";
  const router = useRouter();
  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [password, setPassword] = useState("");
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState("");
  const [googleReady, setGoogleReady] = useState(false);
  const googleBtn = useRef(null);

  function saveSession(name, emailValue, hpValue, via) {
    const acc = getAccount();
    if (!acc || acc.email !== emailValue) {
      writeJSON("tinulung-account", { name, email: emailValue, hp: hpValue || (acc && acc.hp) || "" });
    }
    setSession({ name, email: emailValue, via });
    router.push("/dashboard");
  }

  useEffect(() => {
    let cancelled = false;
    function init() {
      if (cancelled || !window.google || !googleBtn.current) return;
      try {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (res) => {
            const profile = decodeGoogleJwt(res.credential || "");
            if (!profile || !profile.email) { setMsg("Login Google gagal membaca profil. Coba pakai email."); return; }
            window.__tinulungVia = { google: true };
            saveSession(profile.name || profile.email.split("@")[0], profile.email, "", "google");
          },
        });
        window.google.accounts.id.renderButton(googleBtn.current, {
          theme: "outline",
          size: "large",
          width: 320,
          text: isLogin ? "signin_with" : "signup_with",
        });
        setGoogleReady(true);
      } catch {
        setMsg("Tombol Google belum bisa dimuat. Coba pakai email.");
      }
    }
    if (window.google) { init(); return; }
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.defer = true;
    s.onload = init;
    document.head.appendChild(s);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(e) {
    e.preventDefault();
    if (!agree) { setMsg("Centang dulu persetujuan Syarat & Ketentuan dan Kebijakan Privasi."); return; }
    if (!email || !password || (!isLogin && (!nama || !hp))) {
      setMsg("Mohon lengkapi semua kolom dulu ya.");
      return;
    }
    if (isLogin) {
      const acc = getAccount();
      if (acc && acc.email === email) {
        saveSession(acc.name, email, acc.hp, "email");
      } else {
        setMsg("Akun dengan email itu belum terdaftar di perangkat ini. Daftar dulu.");
      }
    } else {
      saveSession(nama, email, hp, "email");
    }
  }

  return (
    <div className="auth-wrap">
      <img src="/tinulung-logo-hd.png" alt="Tinulung" className="auth-logo" />
      <h1>{isLogin ? "Masuk ke akunmu" : "Buat akunmu"}</h1>
      <p className="lead">
        {isLogin
          ? "Masuk ke dashboard pelanggan Tinulung — pesan T-Bike, T-Car, T-Delivere, dan T-Food di Karesidenan Madiun."
          : "Daftar ke dashboard pelanggan Tinulung — satu akun untuk toko Bakulanku dan Tinulung, dengan nama Google dan dompet yang sama."}
      </p>
      <div className="card auth-card">
        <div ref={googleBtn} className="google-btn" />
        {!googleReady && <p style={{ fontSize: "0.9rem" }}>Memuat tombol Google…</p>}
        <p style={{ textAlign: "center", color: "#5b6b8c" }}>— atau pakai email —</p>
        <form onSubmit={submit}>
          {!isLogin && (
            <>
              <div className="field"><label>Nama lengkap</label><input value={nama} onChange={(e) => setNama(e.target.value)} /></div>
              <div className="field"><label>No. HP / WhatsApp</label><input value={hp} onChange={(e) => setHp(e.target.value)} /></div>
            </>
          )}
          <div className="field"><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="field"><label>Kata sandi</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <label className="agree">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>Saya menyetujui Syarat &amp; Ketentuan dan Kebijakan Privasi Tinulung by Bakulanku.</span>
          </label>
          <button className="btn" type="submit" style={{ width: "100%" }} disabled={!agree}>
            {isLogin ? "Masuk" : "Daftar"}
          </button>
        </form>
        {msg && <p>{msg}</p>}
        <p>
          {isLogin ? (
            <>Belum punya akun? <Link href={`${authBase}/daftar`}>Daftar di sini</Link></>
          ) : (
            <>Sudah punya akun? <Link href={`${authBase}/masuk`}>Masuk di sini</Link></>
          )}
        </p>
      </div>
    </div>
  );
}
